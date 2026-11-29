import { z } from 'zod';
import { debtStatusSchema } from './clients';
import { alertPreferencesShape } from './business';
import { formatMoney } from './money';

/* -------------------------------------------------------------------------- */
/* Alertas de cobranza (RF-06.1)                                               */
/* -------------------------------------------------------------------------- */

export const AlertType = {
  /** Al menos un fío abierto vence HOY. */
  DUE_TODAY: 'DUE_TODAY',
  /** Fíos abiertos con vencimiento pasado. */
  OVERDUE: 'OVERDUE',
  /** Sin vencidos: su próximo vencimiento cae dentro de la anticipación configurada. */
  UPCOMING: 'UPCOMING',
} as const;
export type AlertType = (typeof AlertType)[keyof typeof AlertType];
export const alertTypeSchema = z.enum([AlertType.DUE_TODAY, AlertType.OVERDUE, AlertType.UPCOMING]);

/** Orden de urgencia de la lista (DUE_TODAY → OVERDUE → UPCOMING). */
export const ALERT_TYPE_RANK: Record<AlertType, number> = { DUE_TODAY: 0, OVERDUE: 1, UPCOMING: 2 };

/**
 * Filtros del Centro de Alertas. `DUE` agrupa "Vencidas" (vence hoy + atrasadas)
 * tal como el chip de notificaciones.jpg; los tipos individuales siguen disponibles.
 */
export const ALERT_FILTERS = ['ALL', 'DUE', 'DUE_TODAY', 'OVERDUE', 'UPCOMING'] as const;
export type AlertFilter = (typeof ALERT_FILTERS)[number];

/** GET /api/alerts?filter= */
export const AlertListQuerySchema = z.object({
  filter: z.enum(ALERT_FILTERS).default('ALL'),
});
export type AlertListQuery = z.output<typeof AlertListQuerySchema>;

export const AlertItemSchema = z.object({
  id: z.uuid(),
  type: alertTypeSchema,
  clientId: z.uuid(),
  clientName: z.string(),
  phoneCountryCode: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  /** DUE_TODAY: lo que vence hoy · OVERDUE: saldo vencido · UPCOMING: lo que vence en `dueDate`. */
  amount: z.string(),
  /** Fecha de referencia (YYYY-MM-DD): vencimiento que originó la alerta (clave de idempotencia). */
  dueDate: z.iso.date(),
  /** Días de retraso (OVERDUE), 0 en otro caso. */
  overdueDays: z.number().int().min(0),
  /** Días que faltan para vencer (UPCOMING), 0 en otro caso. */
  daysUntilDue: z.number().int().min(0),
  isRead: z.boolean(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AlertItem = z.infer<typeof AlertItemSchema>;

export const AlertCountsSchema = z.object({
  all: z.number().int().min(0),
  /** DUE_TODAY + OVERDUE */
  due: z.number().int().min(0),
  dueToday: z.number().int().min(0),
  overdue: z.number().int().min(0),
  upcoming: z.number().int().min(0),
});
export type AlertCounts = z.infer<typeof AlertCountsSchema>;

export const AlertListResponseSchema = z.object({
  items: z.array(AlertItemSchema),
  /** No leídas entre TODAS las alertas activas (independiente del filtro). */
  unreadCount: z.number().int().min(0),
  counts: AlertCountsSchema,
  /** Para el chip "Próximas (1-N días)". */
  alertDaysBeforeDue: z.number().int(),
  notifyBeforeDue: z.boolean(),
});
export type AlertListResponse = z.infer<typeof AlertListResponseSchema>;

export const AlertReadResponseSchema = z.object({
  updated: z.number().int().min(0),
  unreadCount: z.number().int().min(0),
});
export type AlertReadResponse = z.infer<typeof AlertReadResponseSchema>;

/* ----------------------------- Preferencias ------------------------------ */

/** Subconjunto de PATCH /api/business dedicado a alertas (también reutilizable solo). */
export const UpdateAlertPreferencesSchema = z
  .object(alertPreferencesShape)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'No hay cambios para guardar' });
export type UpdateAlertPreferencesDto = z.output<typeof UpdateAlertPreferencesSchema>;

/* -------------------------------------------------------------------------- */
/* Plantillas de WhatsApp (RF-06.2)                                            */
/* -------------------------------------------------------------------------- */

export const WhatsappTemplateTone = {
  FRIENDLY: 'FRIENDLY',
  DUE_TODAY: 'DUE_TODAY',
  URGENT: 'URGENT',
} as const;
export type WhatsappTemplateTone = (typeof WhatsappTemplateTone)[keyof typeof WhatsappTemplateTone];
export const WHATSAPP_TEMPLATE_TONES = ['FRIENDLY', 'DUE_TODAY', 'URGENT'] as const;
export const whatsappTemplateToneSchema = z.enum(WHATSAPP_TEMPLATE_TONES, { message: 'Tono de plantilla inválido' });

export const WHATSAPP_TEMPLATE_MIN = 10;
export const WHATSAPP_TEMPLATE_MAX = 600;

/** Variables soportadas (botones rápidos del editor). */
export const WHATSAPP_TEMPLATE_VARIABLES = ['{cliente}', '{monto}', '{fecha}', '{negocio}', '{dias_retraso}'] as const;

export const WHATSAPP_TEMPLATE_META: Record<WhatsappTemplateTone, { name: string; label: string; hint: string }> = {
  FRIENDLY: { name: 'Amable', label: 'Amable', hint: '(Preventivo)' },
  DUE_TODAY: { name: 'Recordatorio hoy', label: 'Recordatorio', hint: 'hoy' },
  URGENT: { name: 'Urgente', label: 'Urgente', hint: '(Vencido)' },
};

export const DEFAULT_WHATSAPP_TEMPLATES: Record<WhatsappTemplateTone, string> = {
  FRIENDLY:
    'Hola {cliente} 👋, te saludamos de {negocio}. Te recordamos con cariño que tienes un saldo pendiente de {monto} con vencimiento el {fecha}. ¡Gracias por tu preferencia!',
  DUE_TODAY:
    'Hola {cliente}, te saludamos de {negocio}. Te recordamos que hoy ({fecha}) vence tu saldo pendiente de {monto}. ¿Nos ayudas con tu pago? ¡Gracias!',
  URGENT:
    'Hola {cliente}, te saludamos de {negocio}. Te recordamos que tienes un saldo pendiente de {monto} con fecha vencida ({fecha}, {dias_retraso} días de retraso). ¿Nos ayudas a regularizar tu pago? ¡Gracias!',
};

export const whatsappTemplateBodySchema = z
  .string({ message: 'Escribe el texto de la plantilla' })
  .trim()
  .min(WHATSAPP_TEMPLATE_MIN, { message: `La plantilla debe tener al menos ${WHATSAPP_TEMPLATE_MIN} caracteres` })
  .max(WHATSAPP_TEMPLATE_MAX, { message: `La plantilla no puede superar ${WHATSAPP_TEMPLATE_MAX} caracteres` });

/** PATCH /api/whatsapp-templates/:tone — `{ body }` para editar o `{ reset: true }` para restaurar el texto por defecto. */
export const UpdateWhatsappTemplateSchema = z.union([
  z.object({ body: whatsappTemplateBodySchema }).strict(),
  z.object({ reset: z.literal(true) }).strict(),
]);
export type UpdateWhatsappTemplateDto = z.output<typeof UpdateWhatsappTemplateSchema>;

export const WhatsappTemplateSchema = z.object({
  tone: whatsappTemplateToneSchema,
  name: z.string(),
  body: z.string(),
  defaultBody: z.string(),
  isCustomized: z.boolean(),
  updatedAt: z.string(),
});
export type WhatsappTemplate = z.infer<typeof WhatsappTemplateSchema>;

/* ------------------------- Render y enlace wa.me ------------------------- */

const MONTHS_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

/** "2026-11-28" -> "28 de noviembre" (fecha de calendario, sin zona horaria). */
export function formatDueDateEs(isoDate: string | null): string {
  if (!isoDate) return 'sin fecha';
  const [, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return `${d} de ${MONTHS_ES[m - 1] ?? ''}`.trim();
}

/** Primer nombre para el saludo ("María Rodríguez" -> "María"). */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name.trim();

export interface WhatsappTemplateVars {
  clientName: string;
  businessName: string;
  /** Monto string decimal; se formatea con `formatMoney` y la moneda del negocio. */
  amount: string;
  currency: string;
  /** Vencimiento de referencia YYYY-MM-DD (null = sin fecha). */
  dueDate: string | null;
  overdueDays?: number;
}

/**
 * Sustituye `{cliente}`, `{negocio}`, `{monto}`, `{fecha}` y `{dias_retraso}`
 * (insensible a mayúsculas y tolerante a `{{var}}`). Función pura compartida por
 * el backend (log) y la UI (vista previa en vivo).
 */
export function renderWhatsappTemplate(body: string, vars: WhatsappTemplateVars): string {
  const values: Record<string, string> = {
    cliente: firstName(vars.clientName),
    negocio: vars.businessName.trim(),
    monto: formatMoney(vars.amount, vars.currency),
    fecha: formatDueDateEs(vars.dueDate),
    dias_retraso: String(Math.max(0, vars.overdueDays ?? 0)),
  };
  return body.replace(/\{\{?\s*(cliente|negocio|monto|fecha|dias_retraso)\s*\}?\}/gi, (_, key: string) => values[key.toLowerCase()] ?? '');
}

/**
 * Enlace wa.me con sólo dígitos (sin `+`, espacios ni guiones). Si el número ya
 * viene en formato internacional (`+591 7740-4794`), se ignora el código de país
 * para no duplicarlo. Devuelve null si no hay teléfono.
 */
export function buildWhatsappUrl(phoneCountryCode: string | null | undefined, phoneNumber: string | null | undefined, message: string): string | null {
  const raw = (phoneNumber ?? '').trim();
  const numberDigits = raw.replace(/\D/g, '');
  if (!numberDigits) return null;
  const international = raw.startsWith('+') || raw.startsWith('00');
  const digits = international
    ? numberDigits.replace(/^00/, '')
    : `${(phoneCountryCode ?? '').replace(/\D/g, '')}${numberDigits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/* -------------------------------------------------------------------------- */
/* Recordatorios / cobro masivo (RF-06.3)                                      */
/* -------------------------------------------------------------------------- */

export const REMINDER_PRIORITIES = ['OVERDUE', 'DUE_TODAY', 'UPCOMING', 'UP_TO_DATE'] as const;
export type ReminderPriority = (typeof REMINDER_PRIORITIES)[number];

/** Tono sugerido según la situación del cliente. */
export function recommendedToneFor(priority: ReminderPriority): WhatsappTemplateTone {
  return priority === 'OVERDUE' ? 'URGENT' : priority === 'DUE_TODAY' ? 'DUE_TODAY' : 'FRIENDLY';
}

export const BulkReminderCandidateSchema = z.object({
  clientId: z.uuid(),
  name: z.string(),
  phoneCountryCode: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  hasPhone: z.boolean(),
  balance: z.string(),
  /** Pendiente de fíos ya vencidos (dueDate < hoy). */
  overdueAmount: z.string(),
  status: debtStatusSchema,
  priority: z.enum(REMINDER_PRIORITIES),
  recommendedTone: whatsappTemplateToneSchema,
  overdueDays: z.number().int().min(0),
  oldestDueDate: z.iso.date().nullable(),
  /** Último recordatorio registrado (ISO) o null. */
  lastRemindedAt: z.string().nullable(),
  /** Ya se le abrió WhatsApp hoy (calendario del negocio). */
  remindedToday: z.boolean(),
});
export type BulkReminderCandidate = z.infer<typeof BulkReminderCandidateSchema>;

/** POST /api/reminders/log */
export const CreateReminderLogSchema = z
  .object({
    clientId: z.uuid({ message: 'Cliente inválido' }),
    tone: whatsappTemplateToneSchema,
    messagePreview: z.string().trim().min(1).max(WHATSAPP_TEMPLATE_MAX + 400),
  })
  .strict();
export type CreateReminderLogDto = z.output<typeof CreateReminderLogSchema>;

export const ReminderLogSchema = z.object({
  id: z.uuid(),
  clientId: z.uuid(),
  tone: whatsappTemplateToneSchema,
  messagePreview: z.string(),
  createdAt: z.string(),
});
export type ReminderLog = z.infer<typeof ReminderLogSchema>;
