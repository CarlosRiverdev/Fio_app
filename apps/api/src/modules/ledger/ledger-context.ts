import { NotFoundException } from '@nestjs/common';
import { addDaysIso, isValidTimeZone, localIsoDate } from '@fio/shared';
import type { Prisma } from '../../generated/prisma/client.js';

/** Configuración del negocio necesaria para saldos, vencimientos y estados. */
export interface LedgerContext {
  timezone: string;
  /** Hoy (YYYY-MM-DD) en la zona del negocio. */
  today: string;
  alertDaysBeforeDue: number;
  defaultTermDays: number;
  defaultCreditLimit: Prisma.Decimal | null;
}

type Db = Pick<Prisma.TransactionClient, 'business'>;

export async function loadLedgerContext(db: Db, businessId: string, now = new Date()): Promise<LedgerContext> {
  const b = await db.business.findFirst({
    where: { id: businessId, isActive: true },
    select: { timezone: true, alertDaysBeforeDue: true, defaultTermDays: true, defaultCreditLimit: true },
  });
  if (!b) throw new NotFoundException('Negocio no encontrado');
  const timezone = isValidTimeZone(b.timezone) ? b.timezone : 'America/La_Paz';
  return {
    timezone,
    today: localIsoDate(now, timezone),
    alertDaysBeforeDue: b.alertDaysBeforeDue,
    defaultTermDays: b.defaultTermDays,
    defaultCreditLimit: b.defaultCreditLimit,
  };
}

/** YYYY-MM-DD <-> columna DATE (Prisma la expone como Date a medianoche UTC). */
export const isoToDbDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const dbDateToIso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Último día que cuenta como "por vencer" (PENDING). */
export const alertHorizon = (ctx: LedgerContext) => addDaysIso(ctx.today, ctx.alertDaysBeforeDue);
