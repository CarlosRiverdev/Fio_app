import { z } from 'zod';
import { debtStatusSchema } from './clients';

/* -------------------------------------------------------------------------- */
/* Reportes (RF-07.1)                                                          */
/* -------------------------------------------------------------------------- */

export const REPORT_PERIODS = ['week', 'month', 'all'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

export const reportMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Mes inválido (formato YYYY-MM)' });

/** GET /api/reports/overview?period=&month= */
export const ReportsQuerySchema = z.object({
  period: z.enum(REPORT_PERIODS).default('month'),
  /** Sólo aplica a `month`; por defecto, el mes actual del negocio. */
  month: reportMonthSchema.optional(),
});
export type ReportsQueryInput = z.input<typeof ReportsQuerySchema>;
export type ReportsQuery = z.output<typeof ReportsQuerySchema>;

export const ReportKpisSchema = z.object({
  /** SUM(Fio.amount) no anulados del periodo ("12450.00"). */
  fiosGranted: z.string(),
  /** SUM(Payment.amount) no anulados del periodo. */
  paymentsReceived: z.string(),
  /** % entero vs. periodo anterior; null si no hay comparación o el anterior fue 0.00. */
  fiosDeltaPct: z.number().nullable(),
  paymentsDeltaPct: z.number().nullable(),
  /** "vs. mes anterior" | "vs. semana anterior" | "" (histórico). */
  comparisonLabel: z.string(),
});
export type ReportKpis = z.infer<typeof ReportKpisSchema>;

export const ReportSeriesPointSchema = z.object({
  label: z.string(),
  fios: z.string(),
  payments: z.string(),
});
export type ReportSeriesPoint = z.infer<typeof ReportSeriesPointSchema>;

export const TopDebtorSchema = z.object({
  clientId: z.uuid(),
  name: z.string(),
  balance: z.string(),
  status: debtStatusSchema,
  /** Días desde el vencimiento más antiguo (sólo si ya venció). */
  overdueDays: z.number().int().nullable(),
  /** Días que faltan para el vencimiento más antiguo (0 = hoy). */
  daysUntilDue: z.number().int().nullable(),
});
export type TopDebtor = z.infer<typeof TopDebtorSchema>;

export const ReportsOverviewSchema = z.object({
  period: z.enum(REPORT_PERIODS),
  /** Mes consultado YYYY-MM (el del periodo month, o el actual). */
  month: reportMonthSchema,
  /** "Nov 2026" */
  monthLabel: z.string(),
  /** Rango local consultado (YYYY-MM-DD); null en histórico. */
  range: z.object({ from: z.iso.date(), to: z.iso.date() }).nullable(),
  kpis: ReportKpisSchema,
  series: z.array(ReportSeriesPointSchema),
  topDebtors: z.array(TopDebtorSchema),
});
export type ReportsOverview = z.infer<typeof ReportsOverviewSchema>;

const MONTHS_SHORT_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'] as const;

/** "2026-11" -> "Nov 2026" */
export function formatMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${MONTHS_SHORT_ES[m - 1] ?? ''} ${y}`;
}
export const monthShortEs = (m: number) => MONTHS_SHORT_ES[m - 1] ?? '';

/** Variación % entera usando centavos (sin float en la resta); null si `prev` es 0. */
export function deltaPct(currentCents: bigint, previousCents: bigint): number | null {
  if (previousCents === 0n) return null;
  const permille = ((currentCents - previousCents) * 1000n) / previousCents;
  return Math.round(Number(permille) / 10);
}

/* -------------------------------------------------------------------------- */
/* Respaldo en Google Drive (RF-07.3)                                          */
/* -------------------------------------------------------------------------- */

export const BACKUP_STATUSES = ['SUCCESS', 'FAILED'] as const;
export type BackupResultStatus = (typeof BACKUP_STATUSES)[number];

export const BackupLogItemSchema = z.object({
  id: z.uuid(),
  status: z.enum(BACKUP_STATUSES),
  fileName: z.string().nullable(),
  driveFileId: z.string().nullable(),
  sizeBytes: z.number().int().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
});
export type BackupLogItem = z.infer<typeof BackupLogItemSchema>;

export const BackupStatusSchema = z.object({
  connected: z.boolean(),
  googleEmail: z.string().nullable(),
  connectedAt: z.string().nullable(),
  lastBackup: BackupLogItemSchema.nullable(),
  /** Últimos 5 registros, más reciente primero. */
  logs: z.array(BackupLogItemSchema),
});
export type BackupStatus = z.infer<typeof BackupStatusSchema>;

export const BackupConnectResponseSchema = z.object({ url: z.url() });
export type BackupConnectResponse = z.infer<typeof BackupConnectResponseSchema>;

/** GET /api/backup/google/connect?platform=web|android */
export const BackupConnectQuerySchema = z.object({ platform: z.enum(['web', 'android']).default('web') });

/** Códigos de error estables de /api/backup/* (la UI decide el mensaje/acción). */
export const BackupErrorCode = {
  DRIVE_NOT_CONNECTED: 'DRIVE_NOT_CONNECTED',
  DRIVE_RECONNECT_REQUIRED: 'DRIVE_RECONNECT_REQUIRED',
  DRIVE_UPLOAD_FAILED: 'DRIVE_UPLOAD_FAILED',
  BACKUP_IN_PROGRESS: 'BACKUP_IN_PROGRESS',
  DRIVE_NOT_CONFIGURED: 'DRIVE_NOT_CONFIGURED',
  /** Google no respondió a tiempo (red lenta o Drive caído): reintentar. */
  DRIVE_TIMEOUT: 'DRIVE_TIMEOUT',
} as const;
export type BackupErrorCode = (typeof BackupErrorCode)[keyof typeof BackupErrorCode];

/** Deep link de Android al volver de conectar Drive (intent-filter fioapp://backup). */
export const ANDROID_BACKUP_CALLBACK_URL = 'fioapp://backup/callback';

/** Versión del formato del snapshot JSON (incrementar si cambia su estructura). */
export const BACKUP_SCHEMA_VERSION = 1;
