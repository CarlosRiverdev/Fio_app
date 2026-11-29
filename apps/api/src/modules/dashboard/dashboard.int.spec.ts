/**
 * Integración contra PostgreSQL real (DATABASE_URL de .env). Se omite si la BD
 * no está disponible. Cubre CA-01 (exactitud y multi-tenant) y CA-03 (anulados,
 * búsqueda y filtros) de la Etapa 3.
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import {
  CreateClientSchema,
  CreateFioSchema,
  CreatePaymentSchema,
  DashboardQuerySchema,
  addDaysIso,
  localIsoDate,
  type CreateFioInput,
  type CreatePaymentInput,
  type DashboardQueryInput,
} from '@fio/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AlertsService } from '../alerts/alerts.service.js';
import { ClientsService } from '../clients/clients.service.js';
import { AccountLedgerService } from '../ledger/account-ledger.service.js';
import { DashboardService } from './dashboard.service.js';

const prisma = new PrismaService({ get: () => process.env.DATABASE_URL } as unknown as ConfigService<never, true>);
let dbUp = false;
try {
  await prisma.$queryRaw`SELECT 1`;
  dbUp = true;
} catch {
  /* sin BD: se omite el suite */
}

const ledger = new AccountLedgerService(prisma);
const clients = new ClientsService(prisma);
const dashboard = new DashboardService(prisma, new AlertsService(prisma));
const TZ = 'America/La_Paz';
const today = () => localIsoDate(new Date(), TZ);
const businesses: string[] = [];

async function newBusiness() {
  const b = await prisma.business.create({ data: { name: `Dash ${randomUUID().slice(0, 6)}`, timezone: TZ, alertDaysBeforeDue: 3 } });
  businesses.push(b.id);
  return b.id;
}
const client = (biz: string, name: string, extra: Record<string, unknown> = {}) =>
  clients.create(biz, CreateClientSchema.parse({ name, ...extra }));
const fio = (biz: string, input: Omit<CreateFioInput, 'idempotencyKey'>) =>
  ledger.createFio(biz, null, CreateFioSchema.parse({ idempotencyKey: randomUUID(), ...input }));
const pay = (biz: string, input: Omit<CreatePaymentInput, 'idempotencyKey'>) =>
  ledger.createPayment(biz, null, CreatePaymentSchema.parse({ idempotencyKey: randomUUID(), ...input }));
const dash = (biz: string, q: DashboardQueryInput = {}) => dashboard.get(biz, DashboardQuerySchema.parse(q));

/** Escenario CA-01: A (vencido 100 + vigente 200), B (vencido 150 - abono 50), C (saldo a favor -40). */
async function seedMixed(biz: string) {
  const a = await client(biz, 'Ana Álvarez', { phoneCountryCode: '+591', phoneNumber: '71110000' });
  const b = await client(biz, 'Bruno Benítez');
  const c = await client(biz, 'Carla Cruz');
  await fio(biz, { clientId: a.id, amount: '100.00', dueDate: addDaysIso(today(), -4) });
  await fio(biz, { clientId: a.id, amount: '200.00', dueDate: addDaysIso(today(), 20) });
  await fio(biz, { clientId: b.id, amount: '150.00', dueDate: addDaysIso(today(), -2) });
  await pay(biz, { clientId: b.id, amount: '50.00' });
  await fio(biz, { clientId: c.id, amount: '60.00', dueDate: addDaysIso(today(), -10) });
  await pay(biz, { clientId: c.id, amount: '100.00', allowCreditBalance: true });
  return { a, b, c };
}

afterAll(async () => {
  if (!dbUp) return;
  const ids = businesses;
  await prisma.paymentAllocation.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.fio.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.client.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.business.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe.skipIf(!dbUp)('DashboardService (PostgreSQL)', () => {
  describe('CA-01: exactitud de KPIs', () => {
    it('escenario mixto: total 400.00, vencido 200.00, 2 clientes con saldo, 2 alertas', async () => {
      const biz = await newBusiness();
      const { c } = await seedMixed(biz);
      expect((await clients.statement(biz, c.id)).client.balance).toBe('-40.00');

      const { kpis } = await dash(biz);
      expect(kpis).toEqual({
        totalReceivable: '400.00', // el -40.00 de C no resta
        overdueAmount: '200.00', // 100 de A (no sus 200 vigentes) + 100 pendientes de B
        clientsWithDebtCount: 2,
        alertsCount: 2,
      });
    });

    it('negocio nuevo: todo en cero y sin cuentas', async () => {
      const biz = await newBusiness();
      expect(await dash(biz)).toEqual({
        kpis: { totalReceivable: '0.00', overdueAmount: '0.00', clientsWithDebtCount: 0, alertsCount: 0 },
        recentAccounts: [],
      });
    });

    it('multi-tenant: los datos del negocio B jamás afectan al A', async () => {
      const a = await newBusiness();
      const b = await newBusiness();
      await seedMixed(b);
      const x = await client(a, 'Solo de A');
      await fio(a, { clientId: x.id, amount: '10.50', dueDate: addDaysIso(today(), -1) });

      const r = await dash(a);
      expect(r.kpis).toEqual({ totalReceivable: '10.50', overdueAmount: '10.50', clientsWithDebtCount: 1, alertsCount: 1 });
      expect(r.recentAccounts.map((x) => x.name)).toEqual(['Solo de A']);
    });

    it('clientes desactivados no suman a ningún KPI', async () => {
      const biz = await newBusiness();
      const x = await client(biz, 'Se va');
      await fio(biz, { clientId: x.id, amount: '99.00', dueDate: addDaysIso(today(), -1) });
      await clients.deactivate(biz, x.id);
      expect((await dash(biz)).kpis).toMatchObject({ totalReceivable: '0.00', overdueAmount: '0.00', clientsWithDebtCount: 0 });
    });

    it('alertsCount incluye vencidos y por vencer (ventana de 3 días), no los lejanos', async () => {
      const biz = await newBusiness();
      for (const [name, days] of [['Vence hoy', 0], ['En 3 días', 3], ['En 4 días', 4], ['Ayer', -1]] as const) {
        const x = await client(biz, name);
        await fio(biz, { clientId: x.id, amount: '1.00', dueDate: addDaysIso(today(), days) });
      }
      const { kpis } = await dash(biz);
      expect(kpis.alertsCount).toBe(3);
      expect(kpis.overdueAmount).toBe('1.00'); // sólo "Ayer"; "Vence hoy" aún no está vencido
    });
  });

  describe('CA-03: anulados, último movimiento, búsqueda y filtros', () => {
    it('un fío vencido anulado no suma a overdueAmount', async () => {
      const biz = await newBusiness();
      const x = await client(biz, 'Con error');
      const f = await fio(biz, { clientId: x.id, amount: '500.00', dueDate: addDaysIso(today(), -3) });
      expect((await dash(biz)).kpis.overdueAmount).toBe('500.00');
      await ledger.voidFio(biz, f.fio.id, 'error de tipeo');
      expect((await dash(biz)).kpis).toMatchObject({ overdueAmount: '0.00', totalReceivable: '0.00' });
    });

    it('lastMovement ignora movimientos anulados', async () => {
      const biz = await newBusiness();
      const x = await client(biz, 'Mov');
      await fio(biz, { clientId: x.id, amount: '80.00' });
      const p = await pay(biz, { clientId: x.id, amount: '30.00' });
      let [item] = (await dash(biz)).recentAccounts;
      expect(item!.lastMovement).toMatchObject({ type: 'PAYMENT', amount: '30.00' });

      await ledger.voidPayment(biz, p.payment.id);
      [item] = (await dash(biz)).recentAccounts;
      expect(item!.lastMovement).toMatchObject({ type: 'FIO', amount: '80.00' });
      expect(item!.balance).toBe('80.00');
    });

    it('cliente sin movimientos: lastMovement null', async () => {
      const biz = await newBusiness();
      await client(biz, 'Nuevo');
      const [item] = (await dash(biz)).recentAccounts;
      expect(item).toMatchObject({ name: 'Nuevo', balance: '0.00', status: 'UP_TO_DATE', lastMovement: null });
    });

    it('ordena por actividad más reciente y respeta limit', async () => {
      const biz = await newBusiness();
      const names = ['Primero', 'Segundo', 'Tercero'];
      for (const n of names) {
        const x = await client(biz, n);
        await fio(biz, { clientId: x.id, amount: '1' });
      }
      expect((await dash(biz)).recentAccounts.map((r) => r.name)).toEqual(['Tercero', 'Segundo', 'Primero']);
      expect((await dash(biz, { limit: 2 })).recentAccounts).toHaveLength(2);
    });

    it('búsqueda sin tildes/mayúsculas o por teléfono, y filtros de estado; los KPIs no cambian', async () => {
      const biz = await newBusiness();
      await seedMixed(biz);
      const pending = await client(biz, 'Pedro Pendiente');
      await fio(biz, { clientId: pending.id, amount: '5.00', dueDate: addDaysIso(today(), 2) });
      const names = async (q: DashboardQueryInput) => (await dash(biz, q)).recentAccounts.map((r) => r.name).sort();

      expect(await names({ search: 'ALVAREZ' })).toEqual(['Ana Álvarez']);
      expect(await names({ search: '7111' })).toEqual(['Ana Álvarez']);
      expect(await names({ status: 'OVERDUE' })).toEqual(['Ana Álvarez', 'Bruno Benítez']);
      expect(await names({ status: 'PENDING' })).toEqual(['Pedro Pendiente']);
      expect(await names({ status: 'UP_TO_DATE' })).toEqual(['Carla Cruz']);
      const filtered = await dash(biz, { status: 'PENDING', search: 'pedro' });
      expect(filtered.kpis).toEqual((await dash(biz)).kpis);
      expect(filtered.recentAccounts.every((r) => r.status === 'PENDING')).toBe(true);
    });
  });
});
