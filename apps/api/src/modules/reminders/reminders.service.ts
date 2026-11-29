import { Injectable, NotFoundException } from '@nestjs/common';
import {
  REMINDER_PRIORITIES,
  computeDebtStatus,
  recommendedToneFor,
  type BulkReminderCandidate,
  type CreateReminderLogDto,
  type ReminderLog,
  type ReminderPriority,
} from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { diffDaysIso } from '../alerts/alert-rules.js';
import { dbDateToIso, isoToDbDate, loadLedgerContext } from '../ledger/ledger-context.js';

const RANK = Object.fromEntries(REMINDER_PRIORITIES.map((p, i) => [p, i])) as Record<ReminderPriority, number>;

/** Prioridad de cobro según el vencimiento más antiguo con saldo. */
export function reminderPriority(oldestDueDate: string | null, today: string, alertDaysBeforeDue: number): ReminderPriority {
  if (!oldestDueDate) return 'UP_TO_DATE';
  if (oldestDueDate < today) return 'OVERDUE';
  if (oldestDueDate === today) return 'DUE_TODAY';
  return diffDaysIso(today, oldestDueDate) <= alertDaysBeforeDue ? 'UPCOMING' : 'UP_TO_DATE';
}

/** Recordatorios por WhatsApp (RF-06.3): candidatos priorizados y bitácora de envíos. */
@Injectable()
export class RemindersService {
  constructor(private readonly prisma: PrismaService) {}

  /** GET /api/reminders/candidates — clientes activos con saldo > 0, los más urgentes primero. */
  async candidates(businessId: string, now = new Date()): Promise<BulkReminderCandidate[]> {
    const ctx = await loadLedgerContext(this.prisma, businessId, now);
    const clients = await this.prisma.client.findMany({
      where: { businessId, isActive: true, balance: { gt: 0 } },
      select: { id: true, name: true, phoneCountryCode: true, phoneNumber: true, balance: true, oldestDueDate: true },
    });
    if (clients.length === 0) return [];
    const ids = Prisma.join(clients.map((c) => Prisma.sql`${c.id}::uuid`));
    const [overdue, logs] = await Promise.all([
      this.prisma.$queryRaw<{ clientId: string; amount: string }[]>`
        SELECT "clientId", SUM(balance)::text AS amount FROM "Fio"
        WHERE "businessId" = ${businessId}::uuid AND "clientId" IN (${ids})
          AND status = 'OPEN' AND "voidedAt" IS NULL AND balance > 0 AND "dueDate" < ${isoToDbDate(ctx.today)}::date
        GROUP BY "clientId"`,
      this.prisma.$queryRaw<{ clientId: string; last: Date }[]>`
        SELECT "clientId", MAX("createdAt") AS last FROM "ReminderLog"
        WHERE "businessId" = ${businessId}::uuid AND "clientId" IN (${ids})
        GROUP BY "clientId"`,
    ]);
    const overdueBy = new Map(overdue.map((r) => [r.clientId, new Prisma.Decimal(r.amount).toFixed(2)]));
    const lastBy = new Map(logs.map((r) => [r.clientId, r.last]));

    return clients
      .map((c) => {
        const balance = c.balance.toFixed(2);
        const oldestDueDate = dbDateToIso(c.oldestDueDate);
        const priority = reminderPriority(oldestDueDate, ctx.today, ctx.alertDaysBeforeDue);
        const last = lastBy.get(c.id) ?? null;
        return {
          clientId: c.id,
          name: c.name,
          phoneCountryCode: c.phoneCountryCode,
          phoneNumber: c.phoneNumber,
          hasPhone: Boolean(c.phoneNumber),
          balance,
          overdueAmount: overdueBy.get(c.id) ?? '0.00',
          status: computeDebtStatus({ balance, oldestDueDate }, ctx.today, ctx.alertDaysBeforeDue),
          priority,
          recommendedTone: recommendedToneFor(priority),
          overdueDays: priority === 'OVERDUE' && oldestDueDate ? diffDaysIso(oldestDueDate, ctx.today) : 0,
          oldestDueDate,
          lastRemindedAt: last?.toISOString() ?? null,
          remindedToday: last !== null && new Intl.DateTimeFormat('en-CA', { timeZone: ctx.timezone }).format(last) === ctx.today,
        } satisfies BulkReminderCandidate;
      })
      .sort(
        (a, b) =>
          RANK[a.priority] - RANK[b.priority] ||
          b.overdueDays - a.overdueDays ||
          (a.oldestDueDate ?? '9999').localeCompare(b.oldestDueDate ?? '9999') ||
          new Prisma.Decimal(b.balance).comparedTo(a.balance) ||
          a.name.localeCompare(b.name, 'es'),
      );
  }

  /** POST /api/reminders/log — el usuario abrió WhatsApp para este cliente (no bloquea reenvíos). */
  async log(businessId: string, userId: string | null, dto: CreateReminderLogDto): Promise<ReminderLog> {
    const client = await this.prisma.client.findFirst({ where: { id: dto.clientId, businessId }, select: { id: true } });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    const row = await this.prisma.reminderLog.create({
      data: { businessId, clientId: dto.clientId, createdById: userId, tone: dto.tone, messagePreview: dto.messagePreview.slice(0, 1000) },
      select: { id: true, clientId: true, tone: true, messagePreview: true, createdAt: true },
    });
    return { ...row, createdAt: row.createdAt.toISOString() };
  }
}
