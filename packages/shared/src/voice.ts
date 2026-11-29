import { z } from 'zod';
import { debtStatusSchema } from './clients';
import { PaymentMethod, VoiceFallbackCode, VoiceIntentType, VoiceParseStatus } from './enums';

/* -------------------------------------------------------------------------- */
/* Asistente de voz IA (RF-05)                                                 */
/*                                                                            */
/* Contrato compartido frontend <-> backend. El backend NUNCA persiste nada a  */
/* partir de estas respuestas (RF-05.4): sólo devuelve un borrador prellenado  */
/* que la UI muestra como "Completado por IA" y el usuario confirma.           */
/* Sólo viaja texto, nunca audio (RNF-04.3).                                   */
/* -------------------------------------------------------------------------- */

export const VOICE_TRANSCRIPT_MIN_LENGTH = 2;
export const VOICE_TRANSCRIPT_MAX_LENGTH = 500;
/** Por debajo de este umbral la respuesta se marca LOW_CONFIDENCE. */
export const VOICE_MIN_CONFIDENCE = 0.6;
/** Zona horaria por defecto si ni la petición ni el negocio indican una. */
export const DEFAULT_VOICE_TIMEZONE = 'America/La_Paz';
/** Etiqueta que la UI debe mostrar en los campos prellenados por la IA. */
export const VOICE_AI_FILLED_LABEL = 'Completado por IA';

/** Acepta zonas IANA ("America/La_Paz") u offsets ISO ("-04:00"). */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Quita caracteres de control, normaliza Unicode (NFC) y colapsa espacios. */
export function sanitizeTranscript(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const AMOUNT_REGEX = /^\d+(\.\d{1,2})?$/;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealCalendarDate(v: string): boolean {
  const m = ISO_DATE_REGEX.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Monto decimal exacto como string ("150.50"), positivo, máx. 10 enteros (Decimal(12,2)). */
export const voiceAmountSchema = z
  .string()
  .trim()
  .regex(AMOUNT_REGEX, 'Monto inválido: use formato decimal "150.50"')
  .refine((v) => /[1-9]/.test(v), 'El monto debe ser mayor a 0')
  .refine((v) => v.split('.')[0]!.replace(/^0+(?=\d)/, '').length <= 10, 'Monto excede el máximo');

/** Fecha de calendario YYYY-MM-DD (sin hora ni zona). */
export const isoDateSchema = z
  .string()
  .regex(ISO_DATE_REGEX, 'Fecha inválida: use YYYY-MM-DD')
  .refine(isRealCalendarDate, 'Fecha inexistente');

export const voiceIntentTypeSchema = z.enum([
  VoiceIntentType.CREATE_FIO,
  VoiceIntentType.REGISTER_PAYMENT,
  VoiceIntentType.SEND_REMINDER,
  VoiceIntentType.QUERY_BALANCE,
  VoiceIntentType.UNKNOWN,
]);

export const voicePaymentMethodSchema = z.enum([
  PaymentMethod.CASH,
  PaymentMethod.TRANSFER_QR,
  PaymentMethod.OTHER,
]);

/* ------------------------------- Entrada --------------------------------- */

export const ParseVoiceRequestSchema = z.object({
  /** Texto transcrito en el dispositivo. Se sanitiza antes de validar longitud. */
  transcript: z
    .string()
    .max(VOICE_TRANSCRIPT_MAX_LENGTH * 2)
    .transform(sanitizeTranscript)
    .pipe(z.string().min(VOICE_TRANSCRIPT_MIN_LENGTH).max(VOICE_TRANSCRIPT_MAX_LENGTH)),
  /**
   * Zona horaria para resolver "mañana", "el viernes", "en 15 días".
   * Si se omite: zona del negocio y, en último caso, DEFAULT_VOICE_TIMEZONE.
   */
  timezone: z
    .string()
    .trim()
    .max(64)
    .refine(isValidTimeZone, 'Zona horaria inválida (IANA u offset ISO, ej. "-04:00")')
    .optional(),
  /** "Ahora" de referencia (ISO 8601 con offset). Útil para tests deterministas. */
  nowIso: z.iso.datetime({ offset: true }).optional(),
});
export type ParseVoiceRequestInput = z.input<typeof ParseVoiceRequestSchema>;
export type ParseVoiceRequest = z.output<typeof ParseVoiceRequestSchema>;

/* -------------------------- Salida del LLM ------------------------------- */

/**
 * Salida estructurada que se exige al LLM. Los campos opcionales aceptan
 * ausencia (-> null) para tolerar proveedores que omiten nulos.
 */
export const VoiceIntentOutputSchema = z.object({
  intent: voiceIntentTypeSchema,
  confidence: z.number().min(0).max(1),
  clientName: z.string().trim().min(1).max(120).nullable().default(null),
  amount: voiceAmountSchema.nullable().default(null),
  dueDate: isoDateSchema.nullable().default(null),
  dueDaysOffset: z.number().int().positive().max(3650).nullable().default(null),
  paymentMethod: voicePaymentMethodSchema.nullable().default(null),
  notes: z.string().trim().max(500).nullable().default(null),
  missingFields: z.array(z.string().max(40)).max(10).default([]),
});
export type VoiceIntentOutputInput = z.input<typeof VoiceIntentOutputSchema>;
export type VoiceIntentOutput = z.output<typeof VoiceIntentOutputSchema>;

/* --------------------------- Respuesta API ------------------------------- */

export const voiceParseStatusSchema = z.enum([
  VoiceParseStatus.OK,
  VoiceParseStatus.LOW_CONFIDENCE,
  VoiceParseStatus.UNAVAILABLE,
]);

export const voiceFallbackCodeSchema = z.enum([
  VoiceFallbackCode.LLM_NOT_CONFIGURED,
  VoiceFallbackCode.LLM_TIMEOUT,
  VoiceFallbackCode.LLM_PROVIDER_ERROR,
  VoiceFallbackCode.LLM_INVALID_OUTPUT,
  VoiceFallbackCode.LOW_CONFIDENCE,
  VoiceFallbackCode.UNKNOWN_INTENT,
]);

export const VoiceMatchedClientSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** E.164 (código de país + número) o null. */
  phone: z.string().nullable(),
  /** Saldo exacto como string decimal ("1500.00"). */
  balance: z.string().regex(/^-?\d+\.\d{2}$/),
  /** Similitud 0..1 entre el nombre dictado y el cliente. */
  score: z.number().min(0).max(1),
  /* Datos para que la UI no necesite una segunda petición (consulta de saldo,
     recordatorio por WhatsApp, plazo propio del cliente al anotar un fío). */
  phoneCountryCode: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  status: debtStatusSchema,
  oldestDueDate: isoDateSchema.nullable(),
  /** Plazo propio del cliente (null = usa el del negocio). */
  termDays: z.number().int().nullable(),
});
export type VoiceMatchedClient = z.output<typeof VoiceMatchedClientSchema>;

export const ParseVoiceResponseSchema = z.object({
  status: voiceParseStatusSchema,
  /** Transcripción (sanitizada) tal como se interpretó: la UI nunca la pierde. */
  transcript: z.string(),
  parsed: VoiceIntentOutputSchema.nullable(),
  /** Top 3 candidatos activos del negocio, ordenados por score desc. */
  matchedClients: z.array(VoiceMatchedClientSchema).max(3),
  /** Sólo si hay una única coincidencia de alta confianza. */
  suggestedClientId: z.uuid().nullable(),
  /** true si se dictó un nombre que no coincide con ningún cliente activo. */
  isNewClientSuggested: z.boolean(),
  fallbackCode: voiceFallbackCodeSchema.nullable(),
  /** Mensaje legible para la UI cuando status !== 'OK'. */
  fallbackReason: z.string().nullable(),
  latencyMs: z.number().nonnegative(),
  /**
   * true si `parsed.dueDate` NO se dictó y se completó con el plazo por defecto:
   * la UI no debe etiquetarlo como "Completado por IA" (y puede usar el plazo del cliente).
   */
  dueDateFromDefault: z.boolean(),
  /** Siempre true: el usuario debe confirmar manualmente (RF-05.4). */
  requiresConfirmation: z.literal(true),
});
export type ParseVoiceResponse = z.output<typeof ParseVoiceResponseSchema>;
