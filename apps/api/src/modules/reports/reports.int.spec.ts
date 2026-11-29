/**
 * Integración contra PostgreSQL real: CA-01 (exactitud de reportes, anulados,
 * deltas, zona horaria, top deudores, multi-tenant) y CA-02 (CSV/PDF).
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { CreateClientSchema, CreateFioSchema, CreatePaymentSchema, ReportsQuerySchema, toCents, type ReportsQueryInput } from '@fio/shared';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ClientsService } from '../clients/clients.service.js';
import { AccountLedgerService } from '../ledger/account-ledger.service.js';
import { ExportService } from './export.service.js';
import { ReportsService } from './reports.service.js';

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
const reports = new ReportsService(prisma);
const exporter = new ExportService(prisma);
const TZ = 'America/La_Paz';
/** "Hoy" fijo: domingo 15/11/2026 12:00 en La Paz. */
const NOW = new Date('2026-11-15T16:00:00Z');
const businesses: string[] = [];

async function newBusiness(extra: Record<string, unknown> = {}) {
  const b = await prisma.business.create({ data: { name: `Rep ${randomUUID().slice(0, 6)}`, timezone: TZ, alertDaysBeforeDue: 3, ...extra } });
  businesses.push(b.id);
  return b.id;
}
const client = (biz: string, name: string, extra: Record<string, unknown> = {}) => clients.create(biz, CreateClientSchema.parse({ name, ...extra }));
/** Crea el fío y fija su createdAt (los movimientos reales se fechan con now()). */
async function fio(biz: string, clientId: string, amount: string, at: string, dueDate?: string) {
  const f = await ledger.createFio(biz, null, CreateFioSchema.parse({ idempotencyKey: randomUUID(), clientId, amount, ...(dueDate ? { dueDate } : {}) }));
  await prisma.fio.update({ where: { id: f.fio.id }, data: { createdAt: new Date(at) } });
  return f.fio;
}
async function pay(biz: string, clientId: string, amount: string, at: string) {
  const p = await ledger.createPayment(biz, null, CreatePaymentSchema.parse({ idempotencyKey: randomUUID(), clientId, amount }));
  await prisma.payment.update({ where: { id: p.payment.id }, data: { createdAt: new Date(at) } });
  return p.payment;
}
const overview = (biz: string, q: ReportsQueryInput) => reports.overview(biz, ReportsQuerySchema.parse(q), NOW);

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

/** Nov: 100.10 (Sem1) + 200.20 (Sem2) + 0.01 (Sem5) + anulado 999; Oct: 150.00 (incluye el borde de zona horaria). */
async function seed(biz: string) {
  const ana = await client(biz, 'Ana Álvarez');
  await fio(biz, ana.id, '100.10', '2026-11-03T15:00:00Z');
  await fio(biz, ana.id, '200.20', '2026-11-10T15:00:00Z');
  await fio(biz, ana.id, '0.01', '2026-11-30T15:00:00Z');
  const voided = await fio(biz, ana.id, '999.00', '2026-11-12T15:00:00Z');
  await ledger.voidFio(biz, voided.id, 'error');
  await fio(biz, ana.id, '100.00', '2026-10-05T15:00:00Z');
  // 01/11 02:00 UTC = 31/10 22:00 en La Paz → cuenta en OCTUBRE.
  await fio(biz, ana.id, '50.00', '2026-11-01T02:00:00Z');
  await pay(biz, ana.id, '50.05', '2026-11-03T16:00:00Z');
  return { ana };
}

describe.skipIf(!dbUp)('ReportsService (PostgreSQL)', () => {
  it('CA-01 month: suma sólo activos del mes local, delta vs. mes anterior y serie semanal exacta', async () => {
    const biz = await newBusiness();
    await seed(biz);
    const r = await overview(biz, { period: 'month', month: '2026-11' });
    expect(r.monthLabel).toBe('Nov 2026');
    expect(r.kpis).toEqual({
      fiosGranted: '300.31', // sin el anulado de 999 ni el de 31/10 local
      paymentsReceived: '50.05',
      fiosDeltaPct: 100, // (300.31 - 150) / 150 = 100.2 %
      paymentsDeltaPct: null, // octubre sin cobros: no hay comparación posible
      comparisonLabel: 'vs. mes anterior',
    });
    expect(r.series.map((p) => [p.label, p.fios, p.payments])).toEqual([
      ['Sem 1', '100.10', '50.05'],
      ['Sem 2', '200.20', '0.00'],
      ['Sem 3', '0.00', '0.00'],
      ['Sem 4', '0.00', '0.00'],
      ['Sem 5', '0.01', '0.00'],
    ]);
    expect(r.series.reduce((a, p) => a + toCents(p.fios), 0n)).toBe(toCents(r.kpis.fiosGranted));

    const oct = await overview(biz, { period: 'month', month: '2026-10' });
    expect(oct.kpis).toMatchObject({ fiosGranted: '150.00', fiosDeltaPct: null });
  });

  it('month por defecto = mes actual del negocio', async () => {
    const biz = await newBusiness();
    await seed(biz);
    const r = await overview(biz, { period: 'month' });
    expect(r.month).toBe('2026-11');
  });

  it('week: semana actual lunes-domingo vs. semana anterior, 7 barras', async () => {
    const biz = await newBusiness();
    await seed(biz); // 10/11 (martes) en esta semana; 03/11 en la anterior
    const r = await overview(biz, { period: 'week' });
    expect(r.range).toEqual({ from: '2026-11-09', to: '2026-11-15' });
    expect(r.kpis).toMatchObject({ fiosGranted: '200.20', paymentsReceived: '0.00', fiosDeltaPct: 100, paymentsDeltaPct: -100, comparisonLabel: 'vs. semana anterior' });
    expect(r.series).toHaveLength(7);
    expect(r.series[1]).toEqual({ label: 'Mar', fios: '200.20', payments: '0.00' });
  });

  it('all: histórico acumulado sin deltas y últimos 6 meses', async () => {
    const biz = await newBusiness();
    await seed(biz);
    const r = await overview(biz, { period: 'all' });
    expect(r.kpis).toEqual({ fiosGranted: '450.31', paymentsReceived: '50.05', fiosDeltaPct: null, paymentsDeltaPct: null, comparisonLabel: '' });
    expect(r.series.map((p) => p.label)).toEqual(['Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov']);
    expect(r.series.slice(-2).map((p) => p.fios)).toEqual(['150.00', '300.31']);
  });

  it('top 5 deudores activos por saldo DESC con estado y días', async () => {
    const biz = await newBusiness();
    const names = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => `Cliente ${n}`);
    const amounts = ['10.00', '60.00', '30.00', '50.00', '40.00', '20.00'];
    for (let i = 0; i < names.length; i++) {
      const c = await client(biz, names[i]!);
      await fio(biz, c.id, amounts[i]!, '2026-11-02T15:00:00Z', i === 1 ? '2026-11-03' : i === 3 ? '2026-11-17' : '2026-12-30');
    }
    const inactive = await client(biz, 'Desactivado');
    await fio(biz, inactive.id, '999.00', '2026-11-02T15:00:00Z');
    await clients.deactivate(biz, inactive.id);

    const top = (await overview(biz, { period: 'month' })).topDebtors;
    expect(top.map((t) => [t.name, t.balance])).toEqual([
      ['Cliente B', '60.00'],
      ['Cliente D', '50.00'],
      ['Cliente E', '40.00'],
      ['Cliente C', '30.00'],
      ['Cliente F', '20.00'],
    ]);
    // Las fechas de vencimiento reales dependen del "hoy" real del servidor; se valida la coherencia.
    for (const t of top) {
      expect(t.overdueDays === null || t.daysUntilDue === null).toBe(true);
      if (t.status === 'OVERDUE') expect(t.overdueDays).toBeGreaterThan(0);
    }
  });

  it('CA-01 multi-tenant: datos de B jamás alteran KPIs, serie ni top de A', async () => {
    const a = await newBusiness();
    const b = await newBusiness();
    await seed(b);
    const x = await client(a, 'Solo A');
    await fio(a, x.id, '7.77', '2026-11-04T15:00:00Z');
    const r = await overview(a, { period: 'month', month: '2026-11' });
    expect(r.kpis.fiosGranted).toBe('7.77');
    expect(r.series.reduce((s, p) => s + toCents(p.fios) + toCents(p.payments), 0n)).toBe(777n);
    expect(r.topDebtors.map((t) => t.name)).toEqual(['Solo A']);
    expect((await overview(a, { period: 'all' })).kpis.fiosGranted).toBe('7.77');
  });

  it('negocio vacío: todo en cero, deltas null, sin deudores', async () => {
    const biz = await newBusiness();
    const r = await overview(biz, { period: 'month' });
    expect(r.kpis).toMatchObject({ fiosGranted: '0.00', paymentsReceived: '0.00', fiosDeltaPct: null, paymentsDeltaPct: null });
    expect(r.series.every((p) => p.fios === '0.00' && p.payments === '0.00')).toBe(true);
    expect(r.topDebtors).toEqual([]);
  });
});

describe.skipIf(!dbUp)('ExportService (PostgreSQL)', () => {
  it('CA-02 CSV: BOM UTF-8, sólo clientes activos del negocio, montos consistentes', async () => {
    const a = await newBusiness({ currency: 'Bs.' });
    const b = await newBusiness();
    const peña = await client(a, 'José Peña', { phoneCountryCode: '+591', phoneNumber: '77404794' });
    await fio(a, peña.id, '1450.00', '2026-11-03T15:00:00Z');
    await pay(a, peña.id, '450.50', '2026-11-04T15:00:00Z');
    const off = await client(a, 'Inactivo Ñandú');
    await clients.deactivate(a, off.id);
    await client(b, 'Cliente de B');

    const csv = exporter.buildCsv(await exporter.snapshot(a));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe(
      'Nombre;Teléfono;Saldo actual (Bs.);Total fiado (Bs.);Total abonado (Bs.);Estado;Vencimiento más antiguo;Límite de crédito (Bs.)',
    );
    expect(lines).toHaveLength(2);
    const cols = lines[1]!.split(';');
    expect(cols.slice(0, 5)).toEqual(['José Peña', "'+591 77404794", '999,50', '1450,00', '450,50']);
    expect(cols[7]).toBe('Sin límite');
    expect(csv).not.toContain('Ñandú');
    expect(csv).not.toContain('Cliente de B');
  });

  it('CA-02 PDF válido con resumen exacto; negocio sin clientes no falla (CSV y PDF)', async () => {
    const a = await newBusiness();
    const c = await client(a, 'Deudor');
    await fio(a, c.id, '820.00', '2026-11-03T15:00:00Z', '2026-01-01');
    const snap = await exporter.snapshot(a);
    expect(snap.summary).toEqual({ totalReceivable: '820.00', overdueAmount: '820.00', clientsWithDebt: 1 });
    const pdf = await exporter.buildPdf(snap);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
    expect(exporter.fileName(snap, 'pdf')).toMatch(/^libreta-fio-\d{4}-\d{2}-\d{2}\.pdf$/);

    const empty = await newBusiness();
    const e = await exporter.snapshot(empty);
    expect(e.rows).toEqual([]);
    expect(exporter.buildCsv(e).trim().split('\r\n')).toHaveLength(1);
    expect((await exporter.buildPdf(e)).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
