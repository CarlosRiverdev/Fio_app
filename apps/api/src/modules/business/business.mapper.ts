import type { BusinessProfile, Currency } from '@fio/shared';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Whitelist de columnas públicas del negocio. Se usa SIEMPRE `select` (nunca
 * el modelo completo) para que secretos como `googleRefreshTokenEnc` no puedan
 * filtrarse aunque se agreguen columnas nuevas.
 */
export const BUSINESS_PROFILE_SELECT = {
  id: true,
  name: true,
  ownerName: true,
  logoUrl: true,
  phoneCountryCode: true,
  phoneNumber: true,
  currency: true,
  timezone: true,
  defaultTermDays: true,
  defaultCreditLimit: true,
  notifyBeforeDue: true,
  alertDaysBeforeDue: true,
  dailyOverdueAlertEnabled: true,
  dailyAlertTime: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.BusinessSelect;

export type BusinessProfileRow = Prisma.BusinessGetPayload<{ select: typeof BUSINESS_PROFILE_SELECT }>;

/** Decimal -> string con 2 decimales exactos (sin pasar por float). */
export function toBusinessProfile(row: BusinessProfileRow): BusinessProfile {
  return {
    id: row.id,
    name: row.name,
    ownerName: row.ownerName,
    logoUrl: row.logoUrl,
    phoneCountryCode: row.phoneCountryCode,
    phoneNumber: row.phoneNumber,
    currency: row.currency.trim() as Currency,
    timezone: row.timezone,
    defaultTermDays: row.defaultTermDays,
    defaultCreditLimit: row.defaultCreditLimit === null ? null : row.defaultCreditLimit.toFixed(2),
    notifyBeforeDue: row.notifyBeforeDue,
    alertDaysBeforeDue: row.alertDaysBeforeDue,
    dailyOverdueAlertEnabled: row.dailyOverdueAlertEnabled,
    dailyAlertTime: row.dailyAlertTime,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
