/**
 * Integración contra PostgreSQL real (DATABASE_URL de .env): FOR UPDATE,
 * idempotencia concurrente, FIFO y aislamiento multi-tenant no se pueden
 * probar con mocks. Se omite automáticamente si la BD no está disponible.
 */
import 'dotenv/config';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  CreateClientSchema,
  CreateFioSchema,
  CreatePaymentSchema,
  OVERPAYMENT_CONFIRMATION_REQUIRED,
  addDaysIso,
  localIsoDate,
  type CreateFioInput,
  type CreatePaymentInput,
} from '@fio/shared';
import type { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ClientsService } from '../clients/clients.service.js';
import { AccountLedgerService } from './account-ledger.service.js';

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
const TZ = 'America/La_Paz';
const today = () => localIsoDate(new Date(), TZ);
const businesses: string[] = [];

async function newBusiness(alertDays = 3) {
  const b = await prisma.business.create({
    data: { name: `Test ${randomUUID().slice(0, 6)}`, timezone: TZ, currency: 'MXN', alertDaysBeforeDue: alertDays },
  });
  businesses.push(b.id);
  return b.id;
}
const newClient = (businessId: string, name = 'María Rodríguez', extra: Record<string, unknown> = {}) =>
  clients.create(businessId, CreateClientSchema.parse({ name, ...extra }));
const fio = (businessId: string, input: Omit<CreateFioInput, 'idempotencyKey'> & { idempotencyKey?: string }) =>
  ledger.createFio(businessId, null, CreateFioSchema.parse({ idempotencyKey: randomUUID(), ...input }));
const pay = (businessId: string, input: Omit<CreatePaymentInput, 'idempotencyKey'> & { idempotencyKey?: string }) =>
  ledger.createPayment(businessId, null, CreatePaymentSchema.parse({ idempotencyKey: randomUUID(), ...input }));

async function invariant(clientId: string) {
  const [row] = await prisma.$queryRaw<{ balance: string; expected: string }[]>`
    SELECT c.balance::text AS balance,
      ((SELECT COALESCE(SUM(amount),0) FROM "Fio" WHERE "clientId" = c.id AND "voidedAt" IS NULL)
     - (SELECT COALESCE(SUM(amount),0) FROM "Payment" WHERE "clientId" = c.id AND "voidedAt" IS NULL))::text AS expected
    FROM "Client" c WHERE c.id = ${clientId}::uuid`;
  return row!;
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

describe.skipIf(!dbUp)('AccountLedger (PostgreSQL)', () => {
  describe('CA-02: fíos y estados', () => {
    it('fío de "120.50" incrementa balance exacto y fija oldestDueDate en una transacción', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      const due = addDaysIso(today(), 20);
      const r = await fio(biz, { clientId: c.id, amount: '120.50', dueDate: due, notes: 'Pan, leche' });
      expect(r.client.balance).toBe('120.50');
      expect(r.client.oldestDueDate).toBe(due);
      expect(r.fio).toMatchObject({ amount: '120.50', pendingAmount: '120.50', description: 'Pan, leche', origin: 'MANUAL' });
      expect(r.replayed).toBe(false);
    });

    it('crea el cliente al vuelo (newClient) dentro de la misma transacción', async () => {
      const biz = await newBusiness();
      const r = await fio(biz, { newClient: { name: 'Cliente Rápido' }, amount: '50' });
      expect(r.client.name).toBe('Cliente Rápido');
      expect(r.client.balance).toBe('50.00');
    });

    it('si el cliente al vuelo falla (teléfono duplicado) no queda ningún fío (rollback)', async () => {
      const biz = await newBusiness();
      await newClient(biz, 'Original', { phoneCountryCode: '+591', phoneNumber: '70000001' });
      await expect(
        fio(biz, { newClient: { name: 'Copia', phoneCountryCode: '+591', phoneNumber: '70000001' }, amount: '10' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(await prisma.fio.count({ where: { businessId: biz } })).toBe(0);
      expect(await prisma.client.count({ where: { businessId: biz } })).toBe(1);
    });

    it('sin dueDate usa hoy + plazo del cliente (o del negocio)', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz, 'Con plazo', { termDays: 30 });
      const r = await fio(biz, { clientId: c.id, amount: '10' });
      expect(r.fio.dueDate).toBe(addDaysIso(today(), 30));
    });

    it('OVERDUE si vence antes de hoy; PENDING dentro de la ventana; UP_TO_DATE fuera de ella o sin deuda', async () => {
      const biz = await newBusiness(3);
      const overdue = await newClient(biz, 'Vencido');
      const pending = await newClient(biz, 'Pendiente');
      const later = await newClient(biz, 'Más adelante');
      expect((await fio(biz, { clientId: overdue.id, amount: '1', dueDate: addDaysIso(today(), -1) })).client.status).toBe('OVERDUE');
      expect((await fio(biz, { clientId: pending.id, amount: '1', dueDate: addDaysIso(today(), 3) })).client.status).toBe('PENDING');
      expect((await fio(biz, { clientId: later.id, amount: '1', dueDate: addDaysIso(today(), 4) })).client.status).toBe('UP_TO_DATE');
      expect((await pay(biz, { clientId: overdue.id, amount: '1' })).client.status).toBe('UP_TO_DATE');
    });

    it('marca creditLimitExceeded pero guarda el fío', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz, 'Con límite', { creditLimit: '100.00' });
      expect((await fio(biz, { clientId: c.id, amount: '100.00' })).creditLimitExceeded).toBe(false);
      const r = await fio(biz, { clientId: c.id, amount: '0.01' });
      expect(r.creditLimitExceeded).toBe(true);
      expect(r.client.balance).toBe('100.01');
    });
  });

  describe('CA-03: abonos FIFO y sobrepago', () => {
    it('abono de 150 liquida el fío vencido de 100, aplica 50 al de 200 y pasa de OVERDUE a UP_TO_DATE', async () => {
      const biz = await newBusiness(3);
      const c = await newClient(biz);
      const f1 = await fio(biz, { clientId: c.id, amount: '100.00', dueDate: addDaysIso(today(), -5) });
      const due2 = addDaysIso(today(), 10);
      const f2 = await fio(biz, { clientId: c.id, amount: '200.00', dueDate: due2 });
      expect(f2.client.status).toBe('OVERDUE');

      const r = await pay(biz, { clientId: c.id, amount: '150.00', method: 'CASH' });
      expect(r.payment.allocations).toEqual([
        { fioId: f1.fio.id, amount: '100.00' },
        { fioId: f2.fio.id, amount: '50.00' },
      ]);
      expect(r.client).toMatchObject({ balance: '150.00', oldestDueDate: due2, status: 'UP_TO_DATE' });
      const fios = await prisma.fio.findMany({ where: { clientId: c.id }, orderBy: { amount: 'asc' } });
      expect(fios.map((f) => [f.balance.toFixed(2), f.status])).toEqual([['0.00', 'PAID'], ['150.00', 'OPEN']]);
    });

    it('rechaza con 409 OVERPAYMENT_CONFIRMATION_REQUIRED sin confirmación y no crea el abono', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      await fio(biz, { clientId: c.id, amount: '100.00' });
      const err = await pay(biz, { clientId: c.id, amount: '130.00' }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect((err as ConflictException).getResponse()).toMatchObject({
        code: OVERPAYMENT_CONFIRMATION_REQUIRED,
        currentBalance: '100.00',
        excess: '30.00',
      });
      expect(await prisma.payment.count({ where: { clientId: c.id } })).toBe(0);
    });

    it('con allowCreditBalance deja saldo a favor y lo aplica al siguiente fío', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      await fio(biz, { clientId: c.id, amount: '100.00' });
      const r = await pay(biz, { clientId: c.id, amount: '130.00', allowCreditBalance: true });
      expect(r.client.balance).toBe('-30.00');
      const next = await fio(biz, { clientId: c.id, amount: '50.00' });
      expect(next.fio.pendingAmount).toBe('20.00');
      expect(next.client.balance).toBe('20.00');
    });

    it('liquidar exactamente el saldo no es sobrepago', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      await fio(biz, { clientId: c.id, amount: '99.99' });
      expect((await pay(biz, { clientId: c.id, amount: '99.99' })).client.balance).toBe('0.00');
    });
  });

  describe('CA-04: concurrencia, idempotencia y timeline', () => {
    it('5 peticiones concurrentes con la misma idempotencyKey crean UN fío y suman una sola vez', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      const key = randomUUID();
      const results = await Promise.all(Array.from({ length: 5 }, () => fio(biz, { clientId: c.id, amount: '10.00', idempotencyKey: key })));
      expect(new Set(results.map((r) => r.fio.id)).size).toBe(1);
      expect(results.filter((r) => !r.replayed)).toHaveLength(1);
      expect(await prisma.fio.count({ where: { clientId: c.id } })).toBe(1);
      expect((await invariant(c.id)).balance).toBe('10.00');
    });

    it('lo mismo para abonos (doble toque en "Confirmar Pago")', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      await fio(biz, { clientId: c.id, amount: '100.00' });
      const key = randomUUID();
      await Promise.all(Array.from({ length: 4 }, () => pay(biz, { clientId: c.id, amount: '40.00', idempotencyKey: key })));
      expect(await prisma.payment.count({ where: { clientId: c.id } })).toBe(1);
      expect((await invariant(c.id)).balance).toBe('60.00');
    });

    it('movimientos distintos concurrentes: balance == SUM(fíos activos) - SUM(abonos activos)', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          i % 2 === 0
            ? fio(biz, { clientId: c.id, amount: '3.33' })
            : pay(biz, { clientId: c.id, amount: '1.11', allowCreditBalance: true }),
        ),
      );
      const inv = await invariant(c.id);
      expect(inv.balance).toBe(inv.expected);
      expect(inv.balance).toBe('13.32'); // 6*3.33 - 6*1.11
    });

    it('timeline: runningBalance del movimiento más reciente == Client.balance; anulados no cuentan', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      await fio(biz, { clientId: c.id, amount: '120.00', notes: 'Refresco' });
      const p = await pay(biz, { clientId: c.id, amount: '50.00', method: 'TRANSFER_QR' });
      const voided = await fio(biz, { clientId: c.id, amount: '999.00' });
      await ledger.voidFio(biz, voided.fio.id, 'error');
      await fio(biz, { clientId: c.id, amount: '0.10' });

      const s = await clients.statement(biz, c.id);
      expect(s.timeline[0]!.runningBalance).toBe(s.client.balance);
      expect(s.client.balance).toBe('70.10');
      expect(s).toMatchObject({ totalFios: '120.10', totalPayments: '50.00' });
      expect(s.timeline.map((t) => [t.type, t.amount, t.voided, t.runningBalance])).toEqual([
        ['FIO', '0.10', false, '70.10'],
        ['FIO', '999.00', true, '70.00'],
        ['PAYMENT', '50.00', false, '70.00'],
        ['FIO', '120.00', false, '120.00'],
      ]);
      const payment = s.timeline.find((t) => t.id === p.payment.id)!;
      expect(payment).toMatchObject({ method: 'TRANSFER_QR', origin: 'MANUAL' });
      expect(payment.createdAt).toBeTruthy();
      expect(payment.updatedAt).toBeTruthy();
    });
  });

  describe('void', () => {
    it('anular un fío libera su asignación y el crédito pasa al siguiente fío FIFO', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      const a = await fio(biz, { clientId: c.id, amount: '100.00', dueDate: addDaysIso(today(), 1) });
      const b = await fio(biz, { clientId: c.id, amount: '100.00', dueDate: addDaysIso(today(), 9) });
      await pay(biz, { clientId: c.id, amount: '100.00' }); // liquida A
      const r = await ledger.voidFio(biz, a.fio.id);
      expect(r.fio.status).toBe('VOIDED');
      expect(r.client.balance).toBe('0.00');
      const fb = await prisma.fio.findUniqueOrThrow({ where: { id: b.fio.id } });
      expect([fb.balance.toFixed(2), fb.status]).toEqual(['0.00', 'PAID']);
      // idempotente
      expect((await ledger.voidFio(biz, a.fio.id)).client.balance).toBe('0.00');
    });

    it('anular un abono revierte sus asignaciones y el fío vuelve a deber', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz);
      const due = addDaysIso(today(), -2);
      const f = await fio(biz, { clientId: c.id, amount: '80.00', dueDate: due });
      const p = await pay(biz, { clientId: c.id, amount: '80.00' });
      expect(p.client.status).toBe('UP_TO_DATE');
      const r = await ledger.voidPayment(biz, p.payment.id, 'cheque rebotado');
      expect(r.payment.voidedAt).not.toBeNull();
      expect(r.payment.allocations).toEqual([]);
      expect(r.client).toMatchObject({ balance: '80.00', oldestDueDate: due, status: 'OVERDUE' });
      const ff = await prisma.fio.findUniqueOrThrow({ where: { id: f.fio.id } });
      expect([ff.balance.toFixed(2), ff.status]).toEqual(['80.00', 'OPEN']);
    });
  });

  describe('CA-01: clientes y aislamiento multi-tenant', () => {
    it('un negocio no puede ver ni operar clientes/movimientos de otro (404)', async () => {
      const a = await newBusiness();
      const b = await newBusiness();
      const c = await newClient(a);
      const f = await fio(a, { clientId: c.id, amount: '10.00' });
      const p = await pay(a, { clientId: c.id, amount: '5.00' });

      await expect(clients.statement(b, c.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(clients.update(b, c.id, { name: 'Hack' })).rejects.toBeInstanceOf(NotFoundException);
      await expect(clients.deactivate(b, c.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(fio(b, { clientId: c.id, amount: '1' })).rejects.toBeInstanceOf(NotFoundException);
      await expect(pay(b, { clientId: c.id, amount: '1' })).rejects.toBeInstanceOf(NotFoundException);
      await expect(ledger.voidFio(b, f.fio.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(ledger.voidPayment(b, p.payment.id)).rejects.toBeInstanceOf(NotFoundException);
      expect(await clients.list(b, { filter: 'ALL' })).toEqual([]);
      expect((await clients.statement(a, c.id)).client.balance).toBe('5.00');
    });

    it('filtros y búsqueda por nombre (sin tildes) o teléfono', async () => {
      const biz = await newBusiness(3);
      const overdue = await newClient(biz, 'María Vencida', { phoneCountryCode: '+591', phoneNumber: '71112222' });
      const pending = await newClient(biz, 'Pedro Pendiente');
      const clean = await newClient(biz, 'Ana Al Día');
      await fio(biz, { clientId: overdue.id, amount: '10', dueDate: addDaysIso(today(), -1) });
      await fio(biz, { clientId: pending.id, amount: '10', dueDate: addDaysIso(today(), 1) });
      const names = async (q: Parameters<ClientsService['list']>[1]) => (await clients.list(biz, q)).map((x) => x.name);

      expect(await names({ filter: 'ALL' })).toEqual(['María Vencida', 'Pedro Pendiente', 'Ana Al Día']);
      expect(await names({ filter: 'WITH_DEBT' })).toEqual(['María Vencida', 'Pedro Pendiente']);
      expect(await names({ filter: 'OVERDUE' })).toEqual(['María Vencida']);
      expect(await names({ filter: 'UP_TO_DATE' })).toEqual(['Ana Al Día']);
      expect(await names({ filter: 'ALL', search: 'maria' })).toEqual(['María Vencida']);
      expect(await names({ filter: 'ALL', search: '1112' })).toEqual(['María Vencida']);
      expect(clean.status).toBe('UP_TO_DATE');
    });

    it('editar persiste; desactivar oculta de la libreta sin borrar historial y bloquea nuevos fíos', async () => {
      const biz = await newBusiness();
      const c = await newClient(biz, 'Juan');
      await fio(biz, { clientId: c.id, amount: '10' });
      const u = await clients.update(biz, c.id, { name: 'Juan López', creditLimit: '500.50', phoneCountryCode: '+52', phoneNumber: '5512345678' });
      expect(u).toMatchObject({ name: 'Juan López', creditLimit: '500.50', phoneNumber: '5512345678' });

      await clients.deactivate(biz, c.id);
      expect(await clients.list(biz, { filter: 'ALL' })).toEqual([]);
      const s = await clients.statement(biz, c.id);
      expect(s.client.isActive).toBe(false);
      expect(s.timeline).toHaveLength(1);
      await expect(fio(biz, { clientId: c.id, amount: '1' })).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
