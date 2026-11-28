/** Estado de deuda de un cliente (RF semáforo: al día / pendiente / vencido). */
export const DebtStatus = {
  UP_TO_DATE: 'UP_TO_DATE',
  PENDING: 'PENDING',
  OVERDUE: 'OVERDUE',
} as const;
export type DebtStatus = (typeof DebtStatus)[keyof typeof DebtStatus];

/** Origen del movimiento (trazabilidad RNF-05). */
export const MovementOrigin = {
  MANUAL: 'MANUAL',
  AI_VOICE: 'AI_VOICE',
} as const;
export type MovementOrigin = (typeof MovementOrigin)[keyof typeof MovementOrigin];

export const PaymentMethod = {
  CASH: 'CASH',
  TRANSFER_QR: 'TRANSFER_QR',
  OTHER: 'OTHER',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

/** Intenciones soportadas por el asistente de voz IA (RF-05). */
export const VoiceIntentType = {
  CREATE_FIO: 'CREATE_FIO',
  REGISTER_PAYMENT: 'REGISTER_PAYMENT',
  SEND_REMINDER: 'SEND_REMINDER',
  QUERY_BALANCE: 'QUERY_BALANCE',
  /** La IA no pudo determinar la intención: la UI abre el formulario manual. */
  UNKNOWN: 'UNKNOWN',
} as const;
export type VoiceIntentType = (typeof VoiceIntentType)[keyof typeof VoiceIntentType];

/** Estado de la interpretación por voz (degradación elegante RNF-02.2 / RNF-03.2). */
export const VoiceParseStatus = {
  /** Interpretación fiable: la UI prellena el formulario ("Completado por IA"). */
  OK: 'OK',
  /** La IA respondió pero con confianza baja o JSON inválido: prellenar lo posible y pedir revisión. */
  LOW_CONFIDENCE: 'LOW_CONFIDENCE',
  /** IA no disponible (sin API key, timeout, error de red/proveedor): abrir formulario manual. */
  UNAVAILABLE: 'UNAVAILABLE',
} as const;
export type VoiceParseStatus = (typeof VoiceParseStatus)[keyof typeof VoiceParseStatus];

/** Código estable (para la UI/telemetría) de por qué se degradó la respuesta. */
export const VoiceFallbackCode = {
  LLM_NOT_CONFIGURED: 'LLM_NOT_CONFIGURED',
  LLM_TIMEOUT: 'LLM_TIMEOUT',
  LLM_PROVIDER_ERROR: 'LLM_PROVIDER_ERROR',
  LLM_INVALID_OUTPUT: 'LLM_INVALID_OUTPUT',
  LOW_CONFIDENCE: 'LOW_CONFIDENCE',
  UNKNOWN_INTENT: 'UNKNOWN_INTENT',
} as const;
export type VoiceFallbackCode = (typeof VoiceFallbackCode)[keyof typeof VoiceFallbackCode];

export const UserRole = {
  OWNER: 'OWNER',
  MANAGER: 'MANAGER',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];
