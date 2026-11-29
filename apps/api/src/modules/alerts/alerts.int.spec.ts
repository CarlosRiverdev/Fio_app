/**
 * Integración contra PostgreSQL real (DATABASE_URL de .env). Se omite si la BD
 * no está disponible. Cubre CA-01 (generación idempotente, auto-resolución,
 * leídas, multi-tenant), la sincronización con el badge del Dashboard y CA-04
 * (preferencias que cambian las UPCOMING).
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import {
  CreateClientSchema,
  CreateFioSchema,
  CreatePaymentSchema,
  DashboardQuerySchema,
  UpdateBusinessSchema,
  addDaysIso,
  localIsoDate,
  type CreateFioInput,
} from '@fio/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthService } from '../auth/auth.service.js';
import { BusinessService } from '../business/business.service.js';
import { ClientsService } from '../clients/clients.service.js';
import { DashboardService } from '../dashboard/dashboard.service.js';
import { AccountLedgerService } from '../ledger/account-ledger.service.js';
import { AlertsScheduler } from './alerts.scheduler.js';
import { AlertsService } from './alerts.service.js';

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
const alerts = new AlertsService(prisma);
const dashboard = new DashboardService(prisma, alerts);
const business = new BusinessService(prisma, {} as AuthService);
const TZ = 'America/La_Paz';
const today = () => localIsoDate(new Date(), TZ);
const businesses: string[] = [];

async function newBusiness(extra: Record<string, unknown> = {}) {
  const b = await prisma.business.create({ data: { name: `Alerts ${randomUUID().slice(0, 6)}`, timezone: TZ, alertDaysBeforeDue: 3, ...extra } });
  businesses.push(b.id);
  return b.id;
}
const client = (biz: string, name: string) => clients.create(biz, CreateClientSchema.parse({ name }));
const fio = (biz: string, input: Omit<CreateFioInput, 'idempotencyKey'>) =>
  ledger.createFio(biz, null, CreateFioSchema.parse({ idempotencyKey: randomUUID(), ...input }));
const pay = (biz: string, clientId: string, amount: string) =>
  ledger.createPayment(biz, null, CreatePaymentSchema.parse({ idempotencyKey: randomUUID(), clientId, amount }));
const badge = async (biz: string) => (await dashboard.get(biz, DashboardQuerySchema.parse({}))).kpis.alertsCount;

/** CA-01: vence hoy, atrasado 3 días, vence en 2 días, al corriente (vence en 10) y desactivado. */
async function seed(biz: string) {
  const carlos = await client(biz, 'Carlos López');
  const maria = await client(biz, 'María Rodríguez');
  const ana = await client(biz, 'Ana Gómez');
  const luis = await client(biz, 'Luis Pérez');
  const ido = await client(biz, 'Se Fue');
  await fio(biz, { clientId: carlos.id, amount: '820.00', dueDate: today() });
  await fio(biz, { clientId: maria.id, amount: '1450.00', dueDate: addDaysIso(today(), -3) });
  await fio(biz, { clientId: ana.id, amount: '450.00', dueDate: addDaysIso(today(), 2) });
  await fio(biz, { clientId: luis.id, amount: '600.00', dueDate: addDaysIso(today(), 10) });
  await fio(biz, { clientId: ido.id, amount: '99.00', dueDate: addDaysIso(today(), -1) });
  await clients.deactivate(biz, ido.id);
  return { carlos, maria, ana, luis, ido };
}

afterAll(async () => {
  if (!dbUp) return;
  const ids = businesses;
  await prisma.collectionAlert.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.paymentAllocation.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.fio.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.client.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.business.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe.skipIf(!dbUp)('AlertsService (PostgreSQL)', () => {
  it('CA-01: genera exactamente DUE_TODAY, OVERDUE y UPCOMING, ordenadas por urgencia, con montos y días exactos', async () => {
    const biz = await newBusiness();
    const s = await seed(biz);
    const r = await alerts.list(biz, 'ALL');
    expect(r.items.map((a) => [a.type, a.clientName, a.amount, a.overdueDays, a.daysUntilDue])).toEqual([
      ['DUE_TODAY', 'Carlos López', '820.00', 0, 0],
      ['OVERDUE', 'María Rodríguez', '1450.00', 3, 0],
      ['UPCOMING', 'Ana Gómez', '450.00', 0, 2],
    ]);
    expect(r.items.some((a) => a.clientId === s.luis.id || a.clientId === s.ido.id)).toBe(false);
    expect(r.unreadCount).toBe(3);
    expect(r.counts).toEqual({ all: 3, due: 2, dueToday: 1, overdue: 1, upcoming: 1 });
    expect((await alerts.list(biz, 'DUE')).items.map((a) => a.type)).toEqual(['DUE_TODAY', 'OVERDUE']);
    expect((await alerts.list(biz, 'UPCOMING')).items.map((a) => a.clientName)).toEqual(['Ana Gómez']);
  });

  it('idempotente: llamadas repetidas (incluso concurrentes) no duplican filas ni cambian createdAt', async () => {
    const biz = await newBusiness();
    await seed(biz);
    const first = await alerts.list(biz, 'ALL');
    await Promise.all([alerts.list(biz, 'ALL'), alerts.sync(biz), badge(biz)]);
    const again = await alerts.list(biz, 'ALL');
    expect(await prisma.collectionAlert.count({ where: { businessId: biz } })).toBe(3);
    expect(again.items.map((a) => [a.id, a.createdAt])).toEqual(first.items.map((a) => [a.id, a.createdAt]));
  });

  it('auto-resolución: al liquidar la deuda la alerta desaparece y no cuenta en el badge', async () => {
    const biz = await newBusiness();
    const { maria } = await seed(biz);
    expect(await badge(biz)).toBe(3);
    await pay(biz, maria.id, '1450.00');
    const r = await alerts.list(biz, 'ALL');
    expect(r.items.map((a) => a.clientName)).not.toContain('María Rodríguez');
    expect(r.unreadCount).toBe(2);
    expect(await badge(biz)).toBe(2);
    const row = await prisma.collectionAlert.findFirst({ where: { businessId: biz, clientId: maria.id } });
    expect(row?.resolvedAt).not.toBeNull(); // no se borra: queda auditada
  });

  it('auto-resolución al desactivar y abono parcial actualiza el monto vencido', async () => {
    const biz = await newBusiness();
    const { carlos, maria } = await seed(biz);
    await alerts.list(biz, 'ALL');
    await pay(biz, maria.id, '450.00');
    await clients.deactivate(biz, carlos.id);
    const r = await alerts.list(biz, 'ALL');
    expect(r.items.map((a) => [a.clientName, a.amount])).toEqual([
      ['María Rodríguez', '1000.00'],
      ['Ana Gómez', '450.00'],
    ]);
  });

  it('read y read-all: unreadCount llega a 0 y el badge del Dashboard se oculta', async () => {
    const biz = await newBusiness();
    await seed(biz);
    const { items } = await alerts.list(biz, 'ALL');
    expect(await alerts.markRead(biz, items[0]!.id)).toEqual({ updated: 1, unreadCount: 2 });
    expect(await alerts.markRead(biz, items[0]!.id)).toEqual({ updated: 0, unreadCount: 2 }); // idempotente
    expect(await badge(biz)).toBe(2);
    expect(await alerts.markAllRead(biz)).toEqual({ updated: 2, unreadCount: 0 });
    const after = await alerts.list(biz, 'ALL');
    expect(after.unreadCount).toBe(0);
    expect(after.items.every((a) => a.isRead)).toBe(true);
    expect(await badge(biz)).toBe(0);
  });

  it('una alerta leída que se resuelve y reaparece vuelve como NO leída', async () => {
    const biz = await newBusiness();
    const c = await client(biz, 'Vuelve');
    await fio(biz, { clientId: c.id, amount: '50.00', dueDate: addDaysIso(today(), -2) });
    await alerts.list(biz, 'ALL');
    await alerts.markAllRead(biz);
    await clients.deactivate(biz, c.id);
    await alerts.sync(biz);
    await prisma.client.update({ where: { id: c.id }, data: { isActive: true } });
    expect((await alerts.list(biz, 'ALL')).unreadCount).toBe(1);
  });

  it('multi-tenant: B no ve ni puede marcar alertas de A (404) y read-all de B no toca las de A', async () => {
    const a = await newBusiness();
    const b = await newBusiness();
    await seed(a);
    const { items } = await alerts.list(a, 'ALL');
    expect((await alerts.list(b, 'ALL')).items).toEqual([]);
    await expect(alerts.markRead(b, items[0]!.id)).rejects.toBeInstanceOf(NotFoundException);
    await alerts.markAllRead(b);
    expect((await alerts.list(a, 'ALL')).unreadCount).toBe(3);
  });

  it('CA-04: cambiar la anticipación de 3 a 1 día (o apagar notifyBeforeDue) afecta de inmediato las UPCOMING', async () => {
    const biz = await newBusiness();
    const tomorrow = await client(biz, 'Mañana');
    const twoDays = await client(biz, 'En dos días');
    await fio(biz, { clientId: tomorrow.id, amount: '10.00', dueDate: addDaysIso(today(), 1) });
    await fio(biz, { clientId: twoDays.id, amount: '20.00', dueDate: addDaysIso(today(), 2) });
    expect((await alerts.list(biz, 'UPCOMING')).items.map((a) => a.clientName)).toEqual(['Mañana', 'En dos días']);

    const profile = await business.update(biz, UpdateBusinessSchema.parse({ alertDaysBeforeDue: 1 }));
    expect(profile.alertDaysBeforeDue).toBe(1);
    const r = await alerts.list(biz, 'ALL');
    expect(r.items.map((a) => a.clientName)).toEqual(['Mañana']);
    expect(r.alertDaysBeforeDue).toBe(1);

    await business.update(biz, UpdateBusinessSchema.parse({ notifyBeforeDue: false }));
    expect((await alerts.list(biz, 'ALL')).items).toEqual([]);
    expect(await badge(biz)).toBe(0);
  });

  it('cron diario: sólo sincroniza negocios cuya hora local coincide y con la alerta diaria activa', async () => {
    const on = await newBusiness({ dailyAlertTime: '09:00' });
    const off = await newBusiness({ dailyAlertTime: '09:00', dailyOverdueAlertEnabled: false });
    for (const biz of [on, off]) {
      const c = await client(biz, 'Moroso');
      await fio(biz, { clientId: c.id, amount: '5.00', dueDate: addDaysIso(today(), -1) });
    }
    const scheduler = new AlertsScheduler(prisma, alerts);
    // 13:05Z = 09:05 en La Paz (UTC-4, sin horario de verano).
    const now = new Date(`${today()}T13:05:00Z`);
    await scheduler.run(now);
    expect(await prisma.collectionAlert.count({ where: { businessId: on } })).toBe(1);
    expect(await prisma.collectionAlert.count({ where: { businessId: off } })).toBe(0);
  });
});
