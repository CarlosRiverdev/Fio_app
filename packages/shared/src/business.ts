import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Perfil del negocio y onboarding (RF-01)                                     */
/* -------------------------------------------------------------------------- */

export const CURRENCIES = ['Bs.', 'MXN', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const DEFAULT_CURRENCY: Currency = 'Bs.';

/** Opciones que la UI ofrece como pills; el backend acepta 1..90. */
export const TERM_DAY_OPTIONS = [7, 15, 30] as const;
export const DEFAULT_TERM_DAYS = 7;
export const MIN_TERM_DAYS = 1;
export const MAX_TERM_DAYS = 90;

export const PHONE_COUNTRY_CODES = [
  { code: '+591', country: 'Bolivia', flag: '🇧🇴' },
  { code: '+52', country: 'México', flag: '🇲🇽' },
  { code: '+51', country: 'Perú', flag: '🇵🇪' },
  { code: '+54', country: 'Argentina', flag: '🇦🇷' },
  { code: '+56', country: 'Chile', flag: '🇨🇱' },
  { code: '+57', country: 'Colombia', flag: '🇨🇴' },
  { code: '+1', country: 'EE. UU.', flag: '🇺🇸' },
] as const;
export const DEFAULT_PHONE_COUNTRY_CODE = '+591';

/** Logo ya comprimido en cliente (<= 256x256). */
export const LOGO_MAX_BYTES = 300 * 1024;
/** Tope del archivo original que el usuario puede elegir antes de comprimir. */
export const LOGO_SOURCE_MAX_BYTES = 5 * 1024 * 1024;
export const LOGO_MAX_DIMENSION = 256;

const LOGO_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/** Bytes decodificados de un payload base64 (sin decodificarlo). */
export function base64DecodedSize(b64: string): number {
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

/**
 * Normaliza un teléfono escrito/pegado por el usuario:
 *  - quita espacios, guiones, puntos y paréntesis;
 *  - si viene con prefijo internacional (`+591 7000 0000` o `00591...`) que
 *    coincide con el código de país elegido, lo elimina para no duplicarlo.
 * Devuelve sólo dígitos (puede quedar vacío o inválido: lo valida el schema).
 */
export function normalizePhoneNumber(countryCode: string, raw: string): string {
  const compact = raw.trim().replace(/[\s\-().]/g, '');
  const ccDigits = countryCode.replace(/\D/g, '');
  let international: string | null = null;
  if (compact.startsWith('+')) international = compact.slice(1);
  else if (compact.startsWith('00')) international = compact.slice(2);

  if (international !== null) {
    const digits = international.replace(/\D/g, '');
    return ccDigits && digits.startsWith(ccDigits) ? digits.slice(ccDigits.length) : digits;
  }
  return compact.replace(/\D/g, '');
}

export const businessNameSchema = z
  .string({ message: 'Ingresa el nombre del negocio' })
  .trim()
  .min(1, { message: 'Ingresa el nombre del negocio' })
  .min(2, { message: 'El nombre del negocio debe tener al menos 2 caracteres' })
  .max(80, { message: 'El nombre del negocio no puede superar 80 caracteres' });

export const ownerNameSchema = z
  .string({ message: 'Ingresa el nombre del dueño o encargado' })
  .trim()
  .min(1, { message: 'Ingresa el nombre del dueño o encargado' })
  .min(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  .max(80, { message: 'El nombre no puede superar 80 caracteres' });

export const phoneCountryCodeSchema = z
  .string({ message: 'Elige el código de país' })
  .trim()
  .regex(/^\+\d{1,4}$/, { message: 'Código de país inválido (ej. +591)' });

export const phoneNumberSchema = z
  .string({ message: 'Ingresa el teléfono para WhatsApp' })
  .min(1, { message: 'Ingresa el teléfono para WhatsApp' })
  .regex(/^\d{6,15}$/, { message: 'El teléfono debe tener entre 6 y 15 dígitos' });

export const currencySchema = z.enum(CURRENCIES, { message: 'Moneda no soportada' });

export const termDaysSchema = z
  .number({ message: 'Elige un plazo de cobro' })
  .int({ message: 'El plazo debe ser un número entero de días' })
  .min(MIN_TERM_DAYS, { message: `El plazo mínimo es ${MIN_TERM_DAYS} día` })
  .max(MAX_TERM_DAYS, { message: `El plazo máximo es ${MAX_TERM_DAYS} días` });

export const logoBase64Schema = z
  .string()
  // Corte barato antes del regex: base64 de 300 KB ≈ 410 KB de texto.
  .max(Math.ceil((LOGO_MAX_BYTES * 4) / 3) + 64, { message: 'La imagen supera 300 KB' })
  .regex(LOGO_DATA_URL_RE, { message: 'La imagen debe ser PNG, JPEG o WebP' })
  .refine((v) => base64DecodedSize(v.slice(v.indexOf(',') + 1)) <= LOGO_MAX_BYTES, {
    message: 'La imagen supera 300 KB',
  });

/**
 * Límite de crédito por defecto como string decimal ESTRICTAMENTE positivo
 * (máx. 10 enteros y 2 decimales). Nunca float. `null` = sin límite.
 */
export const creditLimitSchema = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, { message: 'Monto inválido: máximo 10 enteros y 2 decimales' })
  .refine((v) => /[1-9]/.test(v), { message: 'El límite debe ser mayor a 0 (o déjalo vacío para "sin límite")' });

/* ------------------------ Preferencias de alertas ------------------------ */

export const MIN_ALERT_DAYS_BEFORE_DUE = 1;
export const MAX_ALERT_DAYS_BEFORE_DUE = 14;
/** Chips de la UI ("1 / 2 / 3 días antes"); el backend acepta 1..14. */
export const ALERT_DAYS_OPTIONS = [1, 2, 3] as const;
export const DEFAULT_DAILY_ALERT_TIME = '09:00';

export const dailyAlertTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Hora inválida (formato HH:mm)' });

export const alertDaysBeforeDueSchema = z
  .number({ message: 'Elige los días de anticipación' })
  .int()
  .min(MIN_ALERT_DAYS_BEFORE_DUE, { message: `Mínimo ${MIN_ALERT_DAYS_BEFORE_DUE} día` })
  .max(MAX_ALERT_DAYS_BEFORE_DUE, { message: `Máximo ${MAX_ALERT_DAYS_BEFORE_DUE} días` });

export const alertPreferencesShape = {
  notifyBeforeDue: z.boolean(),
  alertDaysBeforeDue: alertDaysBeforeDueSchema,
  dailyOverdueAlertEnabled: z.boolean(),
  dailyAlertTime: dailyAlertTimeSchema,
};

/** Acepta zonas IANA ("America/La_Paz") u offsets ISO ("-04:00"). */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Zonas horarias ofrecidas en Ajustes (el backend acepta cualquier IANA válida). */
export const BUSINESS_TIMEZONES = [
  { value: 'America/La_Paz', label: 'Bolivia (La Paz)' },
  { value: 'America/Mexico_City', label: 'México (CDMX)' },
  { value: 'America/Lima', label: 'Perú (Lima)' },
  { value: 'America/Bogota', label: 'Colombia (Bogotá)' },
  { value: 'America/Santiago', label: 'Chile (Santiago)' },
  { value: 'America/Argentina/Buenos_Aires', label: 'Argentina (Buenos Aires)' },
  { value: 'America/New_York', label: 'EE. UU. (Nueva York)' },
] as const;

export const businessTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((tz) => tz.includes('/') && isValidTimeZone(tz), { message: 'Zona horaria inválida' });

type PhoneInput = { phoneCountryCode?: unknown; phoneNumber?: unknown };

/** Preprocesa el objeto para normalizar el teléfono según el código de país. */
export function withNormalizedPhone(input: unknown): unknown {
  if (!input || typeof input !== 'object') return input;
  const o = input as PhoneInput;
  if (typeof o.phoneNumber !== 'string') return input;
  const cc = typeof o.phoneCountryCode === 'string' ? o.phoneCountryCode.trim() : '';
  return { ...o, phoneNumber: normalizePhoneNumber(cc, o.phoneNumber) };
}

const onboardingObject = z.object({
  businessName: businessNameSchema,
  ownerName: ownerNameSchema,
  phoneCountryCode: phoneCountryCodeSchema,
  phoneNumber: phoneNumberSchema,
  currency: currencySchema.default(DEFAULT_CURRENCY),
  defaultTermDays: termDaysSchema.default(DEFAULT_TERM_DAYS),
  logoBase64: logoBase64Schema.nullish(),
});

/** POST /api/business/onboarding — "Tu negocio en 20 segundos". */
export const CompleteOnboardingSchema = z.preprocess(withNormalizedPhone, onboardingObject);
/** `z.preprocess` tipa la entrada como unknown; se expone la del objeto interno. */
export type CompleteOnboardingInput = z.input<typeof onboardingObject>;
export type CompleteOnboardingDto = z.output<typeof CompleteOnboardingSchema>;

/**
 * PATCH /api/business — actualización parcial del perfil.
 * `logoBase64: null` quita el logo; `defaultCreditLimit: null` = sin límite.
 * El teléfono se envía siempre en pareja (código + número).
 */
const updateBusinessObject = z
  .object({
    businessName: businessNameSchema,
    ownerName: ownerNameSchema,
    phoneCountryCode: phoneCountryCodeSchema,
    phoneNumber: phoneNumberSchema,
    currency: currencySchema,
    defaultTermDays: termDaysSchema,
    defaultCreditLimit: creditLimitSchema.nullable(),
    logoBase64: logoBase64Schema.nullable(),
    timezone: businessTimezoneSchema,
    ...alertPreferencesShape,
  })
  .partial()
  .strict();

export const UpdateBusinessSchema = z.preprocess(
  withNormalizedPhone,
  updateBusinessObject
    .refine((v) => (v.phoneCountryCode === undefined) === (v.phoneNumber === undefined), {
      message: 'Envía el código de país junto con el número',
      path: ['phoneNumber'],
    })
    .refine((v) => Object.keys(v).length > 0, { message: 'No hay cambios para guardar' }),
);
export type UpdateBusinessInput = z.input<typeof updateBusinessObject>;
export type UpdateBusinessDto = z.output<typeof UpdateBusinessSchema>;

/** Perfil público del negocio (nunca incluye secretos como driveRefreshTokenEnc). */
export const BusinessProfileSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  ownerName: z.string().nullable(),
  logoUrl: z.string().nullable(),
  phoneCountryCode: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  currency: currencySchema,
  timezone: z.string(),
  defaultTermDays: z.number().int(),
  /** Decimal serializado como string "500.50"; null = sin límite. */
  defaultCreditLimit: z.string().nullable(),
  /** Preferencias de alertas de cobranza (RF-06.1). */
  notifyBeforeDue: z.boolean(),
  alertDaysBeforeDue: z.number().int(),
  dailyOverdueAlertEnabled: z.boolean(),
  dailyAlertTime: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BusinessProfile = z.infer<typeof BusinessProfileSchema>;
