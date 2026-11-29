import { Injectable } from '@nestjs/common';
import {
  computeDebtStatus,
  type DashboardKpis,
  type DashboardQuery,
  type DashboardResponse,
  type LastMovement,
  type RecentAccountItem,
} from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AlertsService } from '../alerts/alerts.service.js';
import { activeClientsWhere } from '../ledger/client-filters.js';
import { dbDateToIso, isoToDbDate, loadLedgerContext, type LedgerContext } from '../ledger/ledger-context.js';

/**
 * Panel principal (RF-02). Todo se agrega en PostgreSQL (RNF-02.3):
 *  - KPIs de clientes: 1 pasada sobre Client(businessId, isActive, ...) con FILTER.
 *  - Monto vencido: SUM(Fio.balance) vía índice Fio(businessId, status, dueDate).
 *  - Cuentas recientes: índice Client(businessId, isActive, lastMovementAt DESC) + LIMIT,
 *    y el último movimiento activo sólo para esas N cuentas (DISTINCT ON).
 * Los montos viajan como texto (numeric::text) y se normalizan con Prisma.Decimal.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
  ) {}

  async get(businessId: string, query: DashboardQuery, now = new Date()): Promise<DashboardResponse> {
    const ctx = await loadLedgerContext(this.prisma, businessId, now);
    const [kpis, recentAccounts] = await Promise.all([this.kpis(businessId, ctx, now), this.recentAccounts(businessId, ctx, query)]);
    return { kpis, recentAccounts };
  }

  async kpis(businessId: string, ctx: LedgerContext, now = new Date()): Promise<DashboardKpis> {
    const today = isoToDbDate(ctx.today);
    const [[clients], [overdue], unreadAlerts] = await Promise.all([
      // El saldo a favor (balance < 0) queda fuera de FILTER: nunca resta al total.
      this.prisma.$queryRaw<{ total: string; with_debt: number }[]>`
        SELECT
          COALESCE(SUM(balance) FILTER (WHERE balance > 0), 0)::text AS total,
          COUNT(*) FILTER (WHERE balance > 0)::int AS with_debt
        FROM "Client"
        WHERE "businessId" = ${businessId}::uuid AND "isActive" = true`,
      // Sólo la porción vencida: pendiente de cada fío abierto con dueDate < hoy.
      this.prisma.$queryRaw<{ overdue: string }[]>`
        SELECT COALESCE(SUM(f.balance), 0)::text AS overdue
        FROM "Fio" f
        JOIN "Client" c ON c.id = f."clientId" AND c."businessId" = f."businessId"
        WHERE f."businessId" = ${businessId}::uuid
          AND f.status = 'OPEN' AND f."voidedAt" IS NULL AND f.balance > 0
          AND f."dueDate" < ${today}::date
          AND c."isActive" = true`,
      // Badge de la campana = alertas de cobranza activas NO leídas (RF-06.1):
      // "Marcar leídas" en /alerts lo deja en 0.
      this.alerts.syncAndCountUnread(businessId, now),
    ]);
    return {
      totalReceivable: new Prisma.Decimal(clients?.total ?? 0).toFixed(2),
      overdueAmount: new Prisma.Decimal(overdue?.overdue ?? 0).toFixed(2),
      clientsWithDebtCount: clients?.with_debt ?? 0,
      alertsCount: unreadAlerts,
    };
  }

  async recentAccounts(businessId: string, ctx: LedgerContext, query: DashboardQuery): Promise<RecentAccountItem[]> {
    const rows = await this.prisma.client.findMany({
      where: activeClientsWhere(businessId, ctx, { search: query.search, status: query.status }),
      select: {
        id: true,
        name: true,
        phoneCountryCode: true,
        phoneNumber: true,
        balance: true,
        oldestDueDate: true,
        lastMovementAt: true,
        createdAt: true,
      },
      orderBy: [{ lastMovementAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: query.limit,
    });
    const last = await this.lastMovements(businessId, rows.map((r) => r.id));

    return rows.map((r) => {
      const balance = r.balance.toFixed(2);
      const oldestDueDate = dbDateToIso(r.oldestDueDate);
      return {
        clientId: r.id,
        name: r.name,
        phoneCountryCode: r.phoneCountryCode,
        phoneNumber: r.phoneNumber,
        balance,
        status: computeDebtStatus({ balance, oldestDueDate }, ctx.today, ctx.alertDaysBeforeDue),
        oldestDueDate,
        lastActivityAt: (r.lastMovementAt ?? r.createdAt).toISOString(),
        lastMovement: last.get(r.id) ?? null,
      };
    });
  }

  /** Último fío o abono NO anulado por cliente, usando los índices (businessId, clientId, createdAt DESC). */
  async lastMovements(businessId: string, clientIds: string[]): Promise<Map<string, LastMovement>> {
    if (clientIds.length === 0) return new Map();
    const ids = Prisma.join(clientIds.map((id) => Prisma.sql`${id}::uuid`));
    const rows = await this.prisma.$queryRaw<{ clientId: string; type: 'FIO' | 'PAYMENT'; amount: string; createdAt: Date }[]>`
      SELECT DISTINCT ON (m."clientId") m."clientId", m.type, m.amount::text AS amount, m."createdAt"
      FROM (
        SELECT "clientId", 'FIO' AS type, amount, "createdAt", id FROM "Fio"
        WHERE "businessId" = ${businessId}::uuid AND "clientId" IN (${ids}) AND "voidedAt" IS NULL
        UNION ALL
        SELECT "clientId", 'PAYMENT' AS type, amount, "createdAt", id FROM "Payment"
        WHERE "businessId" = ${businessId}::uuid AND "clientId" IN (${ids}) AND "voidedAt" IS NULL
      ) m
      ORDER BY m."clientId", m."createdAt" DESC, m.id DESC`;
    return new Map(
      rows.map((r) => [
        r.clientId,
        { type: r.type, amount: new Prisma.Decimal(r.amount).toFixed(2), createdAt: r.createdAt.toISOString() },
      ]),
    );
  }
}
