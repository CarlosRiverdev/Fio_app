import { normalizeSearchText } from '@fio/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { alertHorizon, isoToDbDate, type LedgerContext } from './ledger-context.js';

/**
 * Filtros de clientes reutilizados por la Libreta y el Dashboard. Replican en
 * SQL a `computeDebtStatus` (mismo "hoy" del negocio y misma ventana de alerta),
 * así los conteos del servidor y los badges de la UI nunca discrepan.
 */
export type ClientStatusFilter = 'ALL' | 'WITH_DEBT' | 'OVERDUE' | 'PENDING' | 'UP_TO_DATE' | 'ALERTS';

export function clientSearchWhere(search: string | undefined): Prisma.ClientWhereInput | null {
  if (!search) return null;
  const name = normalizeSearchText(search);
  const digits = search.replace(/\D/g, '');
  const or: Prisma.ClientWhereInput[] = [];
  if (name) or.push({ nameNormalized: { contains: name } });
  if (digits.length >= 3) or.push({ phoneNumber: { contains: digits } });
  return or.length > 0 ? { OR: or } : { id: { in: [] } };
}

export function clientStatusWhere(filter: ClientStatusFilter, ctx: LedgerContext): Prisma.ClientWhereInput | null {
  const today = isoToDbDate(ctx.today);
  const horizon = isoToDbDate(alertHorizon(ctx));
  switch (filter) {
    case 'ALL':
      return null;
    case 'WITH_DEBT':
      return { balance: { gt: 0 } };
    case 'OVERDUE':
      return { balance: { gt: 0 }, oldestDueDate: { lt: today } };
    case 'PENDING':
      return { balance: { gt: 0 }, oldestDueDate: { gte: today, lte: horizon } };
    case 'ALERTS':
      return { balance: { gt: 0 }, oldestDueDate: { lte: horizon } };
    case 'UP_TO_DATE':
      return { OR: [{ balance: { lte: 0 } }, { oldestDueDate: null }, { oldestDueDate: { gt: horizon } }] };
  }
}

/** where completo: tenant + activos + búsqueda + estado. */
export function activeClientsWhere(
  businessId: string,
  ctx: LedgerContext,
  opts: { search?: string; status: ClientStatusFilter },
): Prisma.ClientWhereInput {
  const and = [clientSearchWhere(opts.search), clientStatusWhere(opts.status, ctx)].filter(
    (w): w is Prisma.ClientWhereInput => w !== null,
  );
  return { businessId, isActive: true, AND: and };
}
