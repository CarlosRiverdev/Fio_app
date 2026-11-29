import { Injectable } from '@nestjs/common';
import {
  addDaysIso,
  computeDebtStatus,
  deltaPct,
  endOfMonthIso,
  formatMonthLabel,
  fromCents,
  monthShortEs,
  toCents,
  type ReportSeriesPoint,
  type ReportsOverview,
  type ReportsQuery,
  type TopDebtor,
} from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { diffDaysIso } from '../alerts/alert-rules.js';
import { dbDateToIso, loadLedgerContext } from '../ledger/ledger-context.js';

/** Rango de días locales, ambos extremos incluidos (YYYY-MM-DD). */
export interface DayRange {
  from: string;
  to: string;
}

interface DayTotals {
  fios: bigint;
  payments: bigint;
}
type DailyMap = Map<string, DayTotals>;

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

/** Lunes (ISO) de la semana de `day`. */
export function mondayOf(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return addDaysIso(day, -((dow + 6) % 7));
}

/** "2026-11" -> "2026-10" */
export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function monthRange(month: string): DayRange {
  return { from: `${month}-01`, to: endOfMonthIso(`${month}-01`) };
}

/** Suma exacta (centavos) de los días de un rango. */
export function sumRange(daily: DailyMap, range: DayRange): DayTotals {
  const out = { fios: 0n, payments: 0n };
  for (let d = range.from; d <= range.to; d = addDaysIso(d, 1)) {
    const t = daily.get(d);
    if (t) {
      out.fios += t.fios;
      out.payments += t.payments;
    }
  }
  return out;
}

const point = (label: string, t: DayTotals): ReportSeriesPoint => ({ label, fios: fromCents(t.fios), payments: fromCents(t.payments) });

/** Semana: 7 barras Lun..Dom. */
export function weekSeries(daily: DailyMap, monday: string): ReportSeriesPoint[] {
  return WEEKDAYS.map((label, i) => {
    const d = addDaysIso(monday, i);
    return point(label, sumRange(daily, { from: d, to: d }));
  });
}

/** Mes: "Sem 1" = días 1-7, ..., "Sem 5" = 29-fin (sólo si el mes tiene más de 28 días). */
export function monthSeries(daily: DailyMap, month: string): ReportSeriesPoint[] {
  const { from, to } = monthRange(month);
  const days = Number(to.slice(8, 10));
  const out: ReportSeriesPoint[] = [];
  for (let k = 0; k * 7 < days; k++) {
    const start = addDaysIso(from, k * 7);
    const end = addDaysIso(from, Math.min(k * 7 + 6, days - 1));
    out.push(point(`Sem ${k + 1}`, sumRange(daily, { from: start, to: end })));
  }
  return out;
}

/** Histórico: últimos 6 meses (incluido el actual). */
export function lastMonthsSeries(daily: DailyMap, currentMonth: string, count = 6): ReportSeriesPoint[] {
  const months: string[] = [currentMonth];
  while (months.length < count) months.unshift(previousMonth(months[0]!));
  return months.map((m) => point(monthShortEs(Number(m.slice(5, 7))), sumRange(daily, monthRange(m))));
}

/**
 * Reportes (RF-07.1). Todo se agrega en PostgreSQL por día LOCAL del negocio
 * (`createdAt AT TIME ZONE business.timezone`) con límites de rango index-friendly
 * sobre (businessId, createdAt). Los anulados (`voidedAt IS NOT NULL`) nunca suman.
 * Las sumas diarias llegan como numeric::text y se acumulan en centavos BigInt:
 * agrupar en semanas/meses jamás pierde un centavo.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Totales por día local en [from, to]. */
  async daily(businessId: string, timezone: string, range: DayRange): Promise<DailyMap> {
    const lower = Prisma.sql`((${range.from}::date)::timestamp AT TIME ZONE ${timezone})`;
    const upper = Prisma.sql`(((${range.to}::date) + 1)::timestamp AT TIME ZONE ${timezone})`;
    const rows = await this.prisma.$queryRaw<{ day: Date; kind: 'F' | 'P'; total: string }[]>`
      SELECT m.day, m.kind, SUM(m.amount)::text AS total FROM (
        SELECT ("createdAt" AT TIME ZONE ${timezone})::date AS day, 'F' AS kind, amount FROM "Fio"
        WHERE "businessId" = ${businessId}::uuid AND "voidedAt" IS NULL AND "createdAt" >= ${lower} AND "createdAt" < ${upper}
        UNION ALL
        SELECT ("createdAt" AT TIME ZONE ${timezone})::date AS day, 'P' AS kind, amount FROM "Payment"
        WHERE "businessId" = ${businessId}::uuid AND "voidedAt" IS NULL AND "createdAt" >= ${lower} AND "createdAt" < ${upper}
      ) m
      GROUP BY m.day, m.kind`;
    const map: DailyMap = new Map();
    for (const r of rows) {
      const key = dbDateToIso(r.day)!;
      const t = map.get(key) ?? { fios: 0n, payments: 0n };
      if (r.kind === 'F') t.fios += toCents(r.total);
      else t.payments += toCents(r.total);
      map.set(key, t);
    }
    return map;
  }

  /** Totales históricos (sin rango). */
  async allTime(businessId: string): Promise<DayTotals> {
    const [row] = await this.prisma.$queryRaw<{ fios: string; payments: string }[]>`
      SELECT
        (SELECT COALESCE(SUM(amount), 0)::text FROM "Fio" WHERE "businessId" = ${businessId}::uuid AND "voidedAt" IS NULL) AS fios,
        (SELECT COALESCE(SUM(amount), 0)::text FROM "Payment" WHERE "businessId" = ${businessId}::uuid AND "voidedAt" IS NULL) AS payments`;
    return { fios: toCents(row?.fios ?? '0'), payments: toCents(row?.payments ?? '0') };
  }

  async topDebtors(businessId: string, today: string, alertDaysBeforeDue: number, take = 5): Promise<TopDebtor[]> {
    const rows = await this.prisma.client.findMany({
      where: { businessId, isActive: true, balance: { gt: 0 } },
      select: { id: true, name: true, balance: true, oldestDueDate: true },
      orderBy: [{ balance: 'desc' }, { name: 'asc' }],
      take,
    });
    return rows.map((r) => {
      const balance = r.balance.toFixed(2);
      const due = dbDateToIso(r.oldestDueDate);
      return {
        clientId: r.id,
        name: r.name,
        balance,
        status: computeDebtStatus({ balance, oldestDueDate: due }, today, alertDaysBeforeDue),
        overdueDays: due && due < today ? diffDaysIso(due, today) : null,
        daysUntilDue: due && due >= today ? diffDaysIso(today, due) : null,
      };
    });
  }

  /** GET /api/reports/overview */
  async overview(businessId: string, query: ReportsQuery, now = new Date()): Promise<ReportsOverview> {
    const ctx = await loadLedgerContext(this.prisma, businessId, now);
    const currentMonth = ctx.today.slice(0, 7);

    if (query.period === 'all') {
      const first = previousMonthN(currentMonth, 5);
      const [totals, daily, topDebtors] = await Promise.all([
        this.allTime(businessId),
        this.daily(businessId, ctx.timezone, { from: `${first}-01`, to: monthRange(currentMonth).to }),
        this.topDebtors(businessId, ctx.today, ctx.alertDaysBeforeDue),
      ]);
      return {
        period: 'all',
        month: currentMonth,
        monthLabel: 'Histórico',
        range: null,
        kpis: {
          fiosGranted: fromCents(totals.fios),
          paymentsReceived: fromCents(totals.payments),
          fiosDeltaPct: null,
          paymentsDeltaPct: null,
          comparisonLabel: '',
        },
        series: lastMonthsSeries(daily, currentMonth),
        topDebtors,
      };
    }

    let current: DayRange;
    let previous: DayRange;
    let month = currentMonth;
    if (query.period === 'week') {
      const monday = mondayOf(ctx.today);
      current = { from: monday, to: addDaysIso(monday, 6) };
      previous = { from: addDaysIso(monday, -7), to: addDaysIso(monday, -1) };
    } else {
      month = query.month ?? currentMonth;
      current = monthRange(month);
      previous = monthRange(previousMonth(month));
    }

    const [daily, topDebtors] = await Promise.all([
      this.daily(businessId, ctx.timezone, { from: previous.from, to: current.to }),
      this.topDebtors(businessId, ctx.today, ctx.alertDaysBeforeDue),
    ]);
    const cur = sumRange(daily, current);
    const prev = sumRange(daily, previous);
    return {
      period: query.period,
      month,
      monthLabel: query.period === 'week' ? 'Esta semana' : formatMonthLabel(month),
      range: current,
      kpis: {
        fiosGranted: fromCents(cur.fios),
        paymentsReceived: fromCents(cur.payments),
        fiosDeltaPct: deltaPct(cur.fios, prev.fios),
        paymentsDeltaPct: deltaPct(cur.payments, prev.payments),
        comparisonLabel: query.period === 'week' ? 'vs. semana anterior' : 'vs. mes anterior',
      },
      series: query.period === 'week' ? weekSeries(daily, current.from) : monthSeries(daily, month),
      topDebtors,
    };
  }
}

function previousMonthN(month: string, n: number): string {
  let m = month;
  for (let i = 0; i < n; i++) m = previousMonth(m);
  return m;
}
