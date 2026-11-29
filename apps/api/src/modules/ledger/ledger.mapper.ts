import { computeDebtStatus, type ClientSummary, type Fio, type Payment } from '@fio/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { dbDateToIso, type LedgerContext } from './ledger-context.js';

export const CLIENT_SUMMARY_SELECT = {
  id: true,
  name: true,
  phoneCountryCode: true,
  phoneNumber: true,
  creditLimit: true,
  termDays: true,
  notes: true,
  balance: true,
  oldestDueDate: true,
  lastMovementAt: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ClientSelect;
export type ClientSummaryRow = Prisma.ClientGetPayload<{ select: typeof CLIENT_SUMMARY_SELECT }>;

/** Decimal -> "1450.00" (sin pasar por Number). */
export const money = (d: Prisma.Decimal) => d.toFixed(2);

export function toClientSummary(row: ClientSummaryRow, ctx: Pick<LedgerContext, 'today' | 'alertDaysBeforeDue'>): ClientSummary {
  const balance = money(row.balance);
  const oldestDueDate = dbDateToIso(row.oldestDueDate);
  return {
    id: row.id,
    name: row.name,
    phoneCountryCode: row.phoneCountryCode,
    phoneNumber: row.phoneNumber,
    creditLimit: row.creditLimit ? money(row.creditLimit) : null,
    termDays: row.termDays,
    notes: row.notes,
    balance,
    oldestDueDate,
    status: computeDebtStatus({ balance, oldestDueDate }, ctx.today, ctx.alertDaysBeforeDue),
    lastActivityAt: (row.lastMovementAt ?? row.createdAt).toISOString(),
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const FIO_SELECT = {
  id: true,
  clientId: true,
  amount: true,
  balance: true,
  description: true,
  dueDate: true,
  status: true,
  origin: true,
  idempotencyKey: true,
  voidedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.FioSelect;
export type FioRow = Prisma.FioGetPayload<{ select: typeof FIO_SELECT }>;

export function toFio(row: FioRow): Fio {
  return {
    id: row.id,
    clientId: row.clientId,
    amount: money(row.amount),
    pendingAmount: money(row.balance),
    description: row.description,
    dueDate: dbDateToIso(row.dueDate),
    status: row.status,
    origin: row.origin,
    idempotencyKey: row.idempotencyKey,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const PAYMENT_SELECT = {
  id: true,
  clientId: true,
  amount: true,
  method: true,
  note: true,
  origin: true,
  idempotencyKey: true,
  voidedAt: true,
  createdAt: true,
  updatedAt: true,
  allocations: { select: { fioId: true, amount: true }, orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.PaymentSelect;
export type PaymentRow = Prisma.PaymentGetPayload<{ select: typeof PAYMENT_SELECT }>;

export function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    clientId: row.clientId,
    amount: money(row.amount),
    method: row.method,
    note: row.note,
    origin: row.origin,
    idempotencyKey: row.idempotencyKey,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    allocations: row.allocations.map((a) => ({ fioId: a.fioId, amount: money(a.amount) })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
