/**
 * Integración contra PostgreSQL real: CRUD de WhatsappTemplate (CA-02),
 * reminders/candidates + reminders/log (CA-03) y aislamiento multi-tenant.
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import {
  CreateClientSchema,
  CreateFioSchema,
  CreateReminderLogSchema,
  DEFAULT_WHATSAPP_TEMPLATES,
  addDaysIso,
  localIsoDate,
  type CreateFioInput,
} from '@fio/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ClientsService } from '../clients/clients.service.js';
import { AccountLedgerService } from '../ledger/account-ledger.service.js';
import { RemindersService } from './reminders.service.js';
import { WhatsappTemplatesService } from './whatsapp-templates.service.js';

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
const templates = new WhatsappTemplatesService(prisma);
const reminders = new RemindersService(prisma);
const TZ = 'America/La_Paz';
const today = () => localIsoDate(new Date(), TZ);
const businesses: string[] = [];

async function newBusiness() {
  const b = await prisma.business.create({ data: { name: `Remind ${randomUUID().slice(0, 6)}`, timezone: TZ, alertDaysBeforeDue: 3 } });
  businesses.push(b.id);
  return b.id;
}
const client = (biz: string, name: string, phone?: string) =>
  clients.create(biz, CreateClientSchema.parse({ name, ...(phone ? { phoneCountryCode: '+591', phoneNumber: phone } : {}) }));
const fio = (biz: string, input: Omit<CreateFioInput, 'idempotencyKey'>) =>
  ledger.createFio(biz, null, CreateFioSchema.parse({ idempotencyKey: randomUUID(), ...input }));
const log = (biz: string, clientId: string) =>
  reminders.log(biz, null, CreateReminderLogSchema.parse({ clientId, tone: 'URGENT', messagePreview: 'Hola, te recordamos tu saldo.' }));

afterAll(async () => {
  if (!dbUp) return;
  const ids = businesses;
  await prisma.reminderLog.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.whatsappTemplate.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.paymentAllocation.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.fio.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.client.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.business.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe.skipIf(!dbUp)('WhatsappTemplatesService (PostgreSQL)', () => {
  it('negocio nuevo: crea las 3 plantillas por defecto una sola vez (incluso con llamadas concurrentes)', async () => {
    const biz = await newBusiness();
    const [a] = await Promise.all([templates.list(biz), templates.list(biz)]);
    expect(a.map((t) => [t.tone, t.name, t.isCustomized])).toEqual([
      ['FRIENDLY', 'Amable', false],
      ['DUE_TODAY', 'Recordatorio hoy', false],
      ['URGENT', 'Urgente', false],
    ]);
    expect(a[2]!.body).toBe(DEFAULT_WHATSAPP_TEMPLATES.URGENT);
    expect(await prisma.whatsappTemplate.count({ where: { businessId: biz } })).toBe(3);
  });

  it('edita y persiste; reset restaura el texto por defecto', async () => {
    const biz = await newBusiness();
    const body = 'Hola {cliente}, recuerda tus {monto} en {negocio}.';
    const updated = await templates.update(biz, 'FRIENDLY', { body });
    expect(updated).toMatchObject({ tone: 'FRIENDLY', body, isCustomized: true });
    expect((await templates.list(biz)).find((t) => t.tone === 'FRIENDLY')!.body).toBe(body);
    const reset = await templates.update(biz, 'FRIENDLY', { reset: true });
    expect(reset).toMatchObject({ body: DEFAULT_WHATSAPP_TEMPLATES.FRIENDLY, isCustomized: false });
  });

  it('multi-tenant: editar en B no altera la plantilla de A', async () => {
    const a = await newBusiness();
    const b = await newBusiness();
    await templates.list(a);
    await templates.update(b, 'URGENT', { body: 'Solo para el negocio B {monto}' });
    expect((await templates.list(a)).find((t) => t.tone === 'URGENT')!.body).toBe(DEFAULT_WHATSAPP_TEMPLATES.URGENT);
  });
});

describe.skipIf(!dbUp)('RemindersService (PostgreSQL)', () => {
  it('candidates: sólo activos con deuda, ordenados OVERDUE > DUE_TODAY > UPCOMING > UP_TO_DATE con tono recomendado', async () => {
    const biz = await newBusiness();
    const later = await client(biz, 'Lejano', '70000004');
    const soon = await client(biz, 'Pronto', '70000003');
    const todayC = await client(biz, 'Hoy', '70000002');
    const late = await client(biz, 'Atrasado');
    const paid = await client(biz, 'Sin deuda', '70000005');
    await fio(biz, { clientId: later.id, amount: '10.00', dueDate: addDaysIso(today(), 20) });
    await fio(biz, { clientId: soon.id, amount: '20.00', dueDate: addDaysIso(today(), 2) });
    await fio(biz, { clientId: todayC.id, amount: '30.00', dueDate: today() });
    await fio(biz, { clientId: late.id, amount: '40.00', dueDate: addDaysIso(today(), -5) });
    await fio(biz, { clientId: late.id, amount: '1.50', dueDate: addDaysIso(today(), 5) });
    void paid;

    const list = await reminders.candidates(biz);
    expect(list.map((c) => [c.name, c.priority, c.recommendedTone, c.hasPhone])).toEqual([
      ['Atrasado', 'OVERDUE', 'URGENT', false],
      ['Hoy', 'DUE_TODAY', 'DUE_TODAY', true],
      ['Pronto', 'UPCOMING', 'FRIENDLY', true],
      ['Lejano', 'UP_TO_DATE', 'FRIENDLY', true],
    ]);
    expect(list[0]).toMatchObject({ balance: '41.50', overdueAmount: '40.00', overdueDays: 5, oldestDueDate: addDaysIso(today(), -5), status: 'OVERDUE' });
    expect(list.every((c) => c.lastRemindedAt === null && !c.remindedToday)).toBe(true);
  });

  it('log: registra el envío y marca "recordado hoy" sin bloquear reenvíos', async () => {
    const biz = await newBusiness();
    const c = await client(biz, 'María', '77404794');
    await fio(biz, { clientId: c.id, amount: '1450.00', dueDate: addDaysIso(today(), -3) });
    const entry = await log(biz, c.id);
    expect(entry).toMatchObject({ clientId: c.id, tone: 'URGENT' });
    await log(biz, c.id); // reenvío permitido
    expect(await prisma.reminderLog.count({ where: { businessId: biz, clientId: c.id } })).toBe(2);
    const [cand] = await reminders.candidates(biz);
    expect(cand).toMatchObject({ remindedToday: true });
    expect(cand!.lastRemindedAt).not.toBeNull();
  });

  it('multi-tenant: B no puede registrar recordatorios de clientes de A (404) ni verlos como candidatos', async () => {
    const a = await newBusiness();
    const b = await newBusiness();
    const c = await client(a, 'De A', '70000001');
    await fio(a, { clientId: c.id, amount: '5.00', dueDate: today() });
    await expect(log(b, c.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(await reminders.candidates(b)).toEqual([]);
  });
});
