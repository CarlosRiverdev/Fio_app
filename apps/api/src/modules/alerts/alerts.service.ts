import { Injectable, NotFoundException } from '@nestjs/common';
import {
  isValidTimeZone,
  localIsoDate,
  type AlertFilter,
  type AlertItem,
  type AlertListResponse,
  type AlertReadResponse,
  type AlertType,
} from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { dbDateToIso, isoToDbDate } from '../ledger/ledger-context.js';
import { compareAlerts, computeDesiredAlerts, diffDaysIso, upcomingHorizon, type DesiredAlert, type DueRow } from './alert-rules.js';

export interface AlertSettings {
  timezone: string;
  today: string;
  notifyBeforeDue: boolean;
  alertDaysBeforeDue: number;
  dailyOverdueAlertEnabled: boolean;
  dailyAlertTime: string;
}

const FILTER_TYPES: Record<AlertFilter, AlertType[] | null> = {
  ALL: null,
  DUE: ['DUE_TODAY', 'OVERDUE'],
  DUE_TODAY: ['DUE_TODAY'],
  OVERDUE: ['OVERDUE'],
  UPCOMING: ['UPCOMING'],
};

/**
 * Alertas de cobranza (RF-06.1). Las alertas se DERIVAN de los fíos abiertos y
 * se persisten sólo para recordar "leída/no leída" y cuándo aparecieron:
 *  - `sync` es idempotente: INSERT ... ON CONFLICT sobre (negocio, cliente,
 *    tipo, fecha de referencia) — llamarla N veces nunca duplica filas.
 *  - Auto-resolución: lo que ya no corresponde (pagó, se desactivó, cambió la
 *    anticipación) recibe `resolvedAt` y deja de listarse/contarse.
 * Todas las consultas filtran por `businessId` del JWT (multi-tenant).
 */
@Injectable()
export class AlertsService {
  constructor(private readonly prisma: PrismaService) {}

  async settings(businessId: string, now = new Date()): Promise<AlertSettings> {
    const b = await this.prisma.business.findFirst({
      where: { id: businessId, isActive: true },
      select: { timezone: true, notifyBeforeDue: true, alertDaysBeforeDue: true, dailyOverdueAlertEnabled: true, dailyAlertTime: true },
    });
    if (!b) throw new NotFoundException('Negocio no encontrado');
    const timezone = isValidTimeZone(b.timezone) ? b.timezone : 'America/La_Paz';
    return { ...b, timezone, today: localIsoDate(now, timezone) };
  }

  /** Pendiente por (cliente, vencimiento) de clientes activos con saldo > 0 hasta `until`. */
  async dueRows(businessId: string, until: string): Promise<DueRow[]> {
    const rows = await this.prisma.$queryRaw<{ clientId: string; dueDate: Date; amount: string }[]>`
      SELECT f."clientId", f."dueDate", SUM(f.balance)::text AS amount
      FROM "Fio" f
      JOIN "Client" c ON c.id = f."clientId" AND c."businessId" = f."businessId"
      WHERE f."businessId" = ${businessId}::uuid
        AND f.status = 'OPEN' AND f."voidedAt" IS NULL AND f.balance > 0
        AND f."dueDate" IS NOT NULL AND f."dueDate" <= ${isoToDbDate(until)}::date
        AND c."isActive" = true AND c.balance > 0
      GROUP BY f."clientId", f."dueDate"`;
    return rows.map((r) => ({ clientId: r.clientId, dueDate: dbDateToIso(r.dueDate)!, amount: r.amount }));
  }

  /** Recalcula y persiste las alertas vigentes del negocio. Devuelve la configuración usada. */
  async sync(businessId: string, now = new Date()): Promise<AlertSettings> {
    const s = await this.settings(businessId, now);
    const horizon = upcomingHorizon(s.today, s.notifyBeforeDue, s.alertDaysBeforeDue);
    const desired = computeDesiredAlerts(await this.dueRows(businessId, horizon ?? s.today), s.today, horizon);
    await this.persist(businessId, desired, now);
    return s;
  }

  private async persist(businessId: string, desired: DesiredAlert[], now: Date): Promise<void> {
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    if (desired.length > 0) {
      const values = Prisma.join(
        desired.map(
          (d) => Prisma.sql`(gen_random_uuid(), ${businessId}::uuid, ${d.clientId}::uuid, ${d.type}::"CollectionAlertType",
            ${isoToDbDate(d.referenceDate)}::date, ${d.amount}::numeric, ${d.overdueDays}, ${now}, ${now})`,
        ),
      );
      // Sólo escribe si algo cambió (monto/días) o si la alerta estaba resuelta y reaparece
      // (en ese caso vuelve como NO leída: es una situación nueva).
      ops.push(this.prisma.$executeRaw`
        INSERT INTO "CollectionAlert" (id, "businessId", "clientId", type, "referenceDate", amount, "overdueDays", "createdAt", "updatedAt")
        VALUES ${values}
        ON CONFLICT ("businessId", "clientId", type, "referenceDate") DO UPDATE SET
          amount = EXCLUDED.amount,
          "overdueDays" = EXCLUDED."overdueDays",
          "readAt" = CASE WHEN "CollectionAlert"."resolvedAt" IS NULL THEN "CollectionAlert"."readAt" ELSE NULL END,
          "resolvedAt" = NULL,
          "updatedAt" = EXCLUDED."updatedAt"
        WHERE "CollectionAlert".amount IS DISTINCT FROM EXCLUDED.amount
           OR "CollectionAlert"."overdueDays" IS DISTINCT FROM EXCLUDED."overdueDays"
           OR "CollectionAlert"."resolvedAt" IS NOT NULL`);
    }
    const keep =
      desired.length > 0
        ? Prisma.sql`AND ("clientId", type, "referenceDate") NOT IN (${Prisma.join(
            desired.map((d) => Prisma.sql`(${d.clientId}::uuid, ${d.type}::"CollectionAlertType", ${isoToDbDate(d.referenceDate)}::date)`),
          )})`
        : Prisma.empty;
    ops.push(this.prisma.$executeRaw`
      UPDATE "CollectionAlert" SET "resolvedAt" = ${now}, "updatedAt" = ${now}
      WHERE "businessId" = ${businessId}::uuid AND "resolvedAt" IS NULL ${keep}`);
    await this.prisma.$transaction(ops);
  }

  private countUnread(businessId: string): Promise<number> {
    return this.prisma.collectionAlert.count({ where: { businessId, resolvedAt: null, readAt: null, client: { isActive: true } } });
  }

  /** Badge de la campana (Dashboard): sincroniza y cuenta las no leídas. */
  async syncAndCountUnread(businessId: string, now = new Date()): Promise<number> {
    await this.sync(businessId, now);
    return this.countUnread(businessId);
  }

  /** GET /api/alerts?filter= */
  async list(businessId: string, filter: AlertFilter, now = new Date()): Promise<AlertListResponse> {
    const s = await this.sync(businessId, now);
    const rows = await this.prisma.collectionAlert.findMany({
      where: { businessId, resolvedAt: null, client: { isActive: true } },
      select: {
        id: true,
        type: true,
        clientId: true,
        referenceDate: true,
        amount: true,
        overdueDays: true,
        readAt: true,
        createdAt: true,
        client: { select: { name: true, phoneCountryCode: true, phoneNumber: true } },
      },
    });
    const all: AlertItem[] = rows
      .map((r) => {
        const dueDate = dbDateToIso(r.referenceDate)!;
        return {
          id: r.id,
          type: r.type,
          clientId: r.clientId,
          clientName: r.client.name,
          phoneCountryCode: r.client.phoneCountryCode,
          phoneNumber: r.client.phoneNumber,
          amount: r.amount.toFixed(2),
          dueDate,
          overdueDays: r.type === 'OVERDUE' ? r.overdueDays : 0,
          daysUntilDue: r.type === 'UPCOMING' ? Math.max(0, diffDaysIso(s.today, dueDate)) : 0,
          isRead: r.readAt !== null,
          readAt: r.readAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
        };
      })
      .sort(compareAlerts);

    const types = FILTER_TYPES[filter];
    const count = (t: AlertType) => all.filter((a) => a.type === t).length;
    return {
      items: types ? all.filter((a) => types.includes(a.type)) : all,
      unreadCount: all.filter((a) => !a.isRead).length,
      counts: {
        all: all.length,
        dueToday: count('DUE_TODAY'),
        overdue: count('OVERDUE'),
        upcoming: count('UPCOMING'),
        due: count('DUE_TODAY') + count('OVERDUE'),
      },
      alertDaysBeforeDue: s.alertDaysBeforeDue,
      notifyBeforeDue: s.notifyBeforeDue,
    };
  }

  /** POST /api/alerts/:id/read — 404 si la alerta no es de este negocio. */
  async markRead(businessId: string, id: string, now = new Date()): Promise<AlertReadResponse> {
    const alert = await this.prisma.collectionAlert.findFirst({ where: { id, businessId }, select: { id: true } });
    if (!alert) throw new NotFoundException('Alerta no encontrada');
    const { count } = await this.prisma.collectionAlert.updateMany({ where: { id, businessId, readAt: null }, data: { readAt: now } });
    return { updated: count, unreadCount: await this.countUnread(businessId) };
  }

  /** POST /api/alerts/read-all — marca todas las activas no leídas del negocio. */
  async markAllRead(businessId: string, now = new Date()): Promise<AlertReadResponse> {
    const { count } = await this.prisma.collectionAlert.updateMany({
      where: { businessId, resolvedAt: null, readAt: null },
      data: { readAt: now },
    });
    return { updated: count, unreadCount: await this.countUnread(businessId) };
  }
}
