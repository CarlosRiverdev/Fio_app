import { z } from 'zod';
import { phoneCountryCodeSchema, phoneNumberSchema, termDaysSchema, withNormalizedPhone } from './business';
import { DebtStatus, MovementOrigin, PaymentMethod } from './enums';
import { positiveAmountSchema } from './money';

/* -------------------------------------------------------------------------- */
/* Clientes y estado de cuenta (RF-03, RF-04.2)                                */
/* -------------------------------------------------------------------------- */

export const CLIENT_NOTES_MAX = 500;
/** Días de anticipación por defecto para marcar PENDING (Business.alertDaysBeforeDue). */
export const DEFAULT_ALERT_DAYS_BEFORE_DUE = 3;

export const clientNameSchema = z
  .string({ message: 'Ingresa el nombre del cliente' })
  .trim()
  .min(1, { message: 'Ingresa el nombre del cliente' })
  .min(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  .max(80, { message: 'El nombre no puede superar 80 caracteres' });

const notesSchema = z.string().trim().max(CLIENT_NOTES_MAX, { message: `Máximo ${CLIENT_NOTES_MAX} caracteres` });

/** Teléfono opcional: número vacío = sin teléfono. Se normaliza igual que en onboarding. */
function optionalPhone(input: unknown): unknown {
  const normalized = withNormalizedPhone(input);
  if (!normalized || typeof normalized !== 'object') return normalized;
  const o = normalized as Record<string, unknown>;
  if (o.phoneNumber === '' || o.phoneNumber === undefined) {
    const { phoneNumber: _n, phoneCountryCode: _c, ...rest } = o;
    return rest;
  }
  return o;
}

const phonePairRefine = <T extends { phoneCountryCode?: unknown; phoneNumber?: unknown }>(v: T) =>
  (v.phoneCountryCode === undefined) === (v.phoneNumber === undefined);
const phonePairIssue = { message: 'Elige el código de país del teléfono', path: ['phoneNumber'] };

/** Cliente creado al vuelo desde "Anotar Fío" (RF-04.1). */
export const quickClientObject = z
  .object({
    name: clientNameSchema,
    phoneCountryCode: phoneCountryCodeSchema.optional(),
    phoneNumber: phoneNumberSchema.optional(),
  })
  .strict();
export const QuickClientSchema = z.preprocess(optionalPhone, quickClientObject.refine(phonePairRefine, phonePairIssue));
export type QuickClientInput = z.input<typeof quickClientObject>;

const createClientObject = z
  .object({
    name: clientNameSchema,
    phoneCountryCode: phoneCountryCodeSchema.optional(),
    phoneNumber: phoneNumberSchema.optional(),
    /** null/ausente = usa Business.defaultCreditLimit */
    creditLimit: positiveAmountSchema.nullish(),
    /** null/ausente = usa Business.defaultTermDays */
    termDays: termDaysSchema.nullish(),
    notes: notesSchema.nullish(),
  })
  .strict();

/** POST /api/clients */
export const CreateClientSchema = z.preprocess(optionalPhone, createClientObject.refine(phonePairRefine, phonePairIssue));
export type CreateClientInput = z.input<typeof createClientObject>;
export type CreateClientDto = z.output<typeof CreateClientSchema>;

const updateClientObject = z
  .object({
    name: clientNameSchema,
    phoneCountryCode: phoneCountryCodeSchema.nullable(),
    phoneNumber: phoneNumberSchema.nullable(),
    creditLimit: positiveAmountSchema.nullable(),
    termDays: termDaysSchema.nullable(),
    notes: notesSchema.nullable(),
  })
  .partial()
  .strict();

/** Normaliza el teléfono si viene como string; `phoneNumber: null` o '' lo quita. */
function updatePhone(input: unknown): unknown {
  if (!input || typeof input !== 'object') return input;
  const o = input as Record<string, unknown>;
  if (o.phoneNumber === null || o.phoneNumber === '') return { ...o, phoneNumber: null, phoneCountryCode: null };
  return withNormalizedPhone(input);
}

/** PATCH /api/clients/:id — parcial; teléfono siempre en pareja (o ambos null). */
export const UpdateClientSchema = z.preprocess(
  updatePhone,
  updateClientObject
    .refine(
      (v) =>
        (v.phoneCountryCode === undefined) === (v.phoneNumber === undefined) &&
        (v.phoneCountryCode === null) === (v.phoneNumber === null),
      phonePairIssue,
    )
    .refine((v) => Object.keys(v).length > 0, { message: 'No hay cambios para guardar' }),
);
export type UpdateClientInput = z.input<typeof updateClientObject>;
export type UpdateClientDto = z.output<typeof UpdateClientSchema>;

export const CLIENT_FILTERS = ['ALL', 'WITH_DEBT', 'OVERDUE', 'UP_TO_DATE'] as const;
export type ClientFilter = (typeof CLIENT_FILTERS)[number];

/** GET /api/clients?search=&filter= */
export const ClientListQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(80)
    .transform((v) => (v ? v : undefined))
    .optional(),
  filter: z.enum(CLIENT_FILTERS).default('ALL'),
});
export type ClientListQuery = z.output<typeof ClientListQuerySchema>;

export const debtStatusSchema = z.enum([DebtStatus.UP_TO_DATE, DebtStatus.PENDING, DebtStatus.OVERDUE]);

export const ClientSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  phoneCountryCode: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  /** Límite propio (null = usa el del negocio). */
  creditLimit: z.string().nullable(),
  termDays: z.number().int().nullable(),
  notes: z.string().nullable(),
  /** Positivo = debe; negativo = saldo a favor. */
  balance: z.string(),
  oldestDueDate: z.iso.date().nullable(),
  status: debtStatusSchema,
  /** lastMovementAt ?? createdAt (ISO). */
  lastActivityAt: z.string(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ClientSummary = z.infer<typeof ClientSummarySchema>;

export const TimelineEntrySchema = z.object({
  id: z.uuid(),
  type: z.enum(['FIO', 'PAYMENT']),
  amount: z.string(),
  /** Fío: notas/productos. Abono: nota. */
  description: z.string().nullable(),
  method: z.enum([PaymentMethod.CASH, PaymentMethod.TRANSFER_QR, PaymentMethod.OTHER]).nullable(),
  dueDate: z.iso.date().nullable(),
  /** Saldo pendiente del fío (null para abonos). */
  pendingAmount: z.string().nullable(),
  origin: z.enum([MovementOrigin.MANUAL, MovementOrigin.AI_VOICE]),
  voided: z.boolean(),
  voidedAt: z.string().nullable(),
  /** Saldo del cliente justo después de este movimiento (los anulados no lo alteran). */
  runningBalance: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TimelineEntry = z.infer<typeof TimelineEntrySchema>;

/** GET /api/clients/:id — estado de cuenta. `timeline` va del más reciente al más antiguo. */
export const ClientStatementSchema = z.object({
  client: ClientSummarySchema,
  /** Límite efectivo (cliente ?? negocio); null = sin límite. */
  effectiveCreditLimit: z.string().nullable(),
  totalFios: z.string(),
  totalPayments: z.string(),
  timeline: z.array(TimelineEntrySchema),
});
export type ClientStatement = z.infer<typeof ClientStatementSchema>;

/**
 * Estado de deuda (RF-04.2). Fechas en YYYY-MM-DD de la zona del negocio.
 *  - OVERDUE: debe y su vencimiento más antiguo ya pasó.
 *  - PENDING: debe y vence dentro de `alertDaysBeforeDue` días (incluido hoy).
 *  - UP_TO_DATE: no debe (saldo <= 0) o vence más adelante.
 */
export function computeDebtStatus(
  input: { balance: string; oldestDueDate: string | null },
  today: string,
  alertDaysBeforeDue: number,
): DebtStatus {
  const owes = /^\d/.test(input.balance.trim()) && /[1-9]/.test(input.balance);
  if (!owes || !input.oldestDueDate) return DebtStatus.UP_TO_DATE;
  if (input.oldestDueDate < today) return DebtStatus.OVERDUE;
  if (input.oldestDueDate <= addDaysIso(today, alertDaysBeforeDue)) return DebtStatus.PENDING;
  return DebtStatus.UP_TO_DATE;
}

/** Suma días a una fecha YYYY-MM-DD (aritmética UTC, sin DST). */
export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Último día del mes de una fecha YYYY-MM-DD. */
export function endOfMonthIso(isoDate: string): string {
  const [y, m] = isoDate.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Fecha de calendario (YYYY-MM-DD) de `now` en la zona `timeZone`. */
export function localIsoDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Minúsculas, sin tildes, sólo alfanuméricos y espacios simples (búsqueda y matching por voz). */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
