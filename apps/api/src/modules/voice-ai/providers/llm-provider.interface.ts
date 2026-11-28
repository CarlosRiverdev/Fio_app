/** Token DI del proveedor LLM activo (seleccionado por LLM_PROVIDER). */
export const LLM_PROVIDER = Symbol('LLM_PROVIDER');

export type LlmProviderName = 'gemini' | 'anthropic';

export interface LlmExtractInput {
  /** Prompt de sistema estático (cacheable). */
  systemPrompt: string;
  /** Contexto dinámico + transcripción delimitada. */
  userPrompt: string;
  /** Se aborta cuando vence LLM_TIMEOUT_MS. */
  signal: AbortSignal;
}

/**
 * Estrategia intercambiable de extracción de intención.
 * Devuelve el JSON crudo del modelo (sin validar): el servicio lo valida con
 * VoiceIntentOutputSchema para que ningún proveedor pueda saltarse el contrato.
 */
export interface LlmProvider {
  readonly name: LlmProviderName;
  readonly model: string;
  /** false si falta LLM_API_KEY: el servicio degrada a UNAVAILABLE sin llamar. */
  isConfigured(): boolean;
  extractIntent(input: LlmExtractInput): Promise<unknown>;
}

/** El proveedor no respondió dentro de LLM_TIMEOUT_MS. */
export class LlmTimeoutError extends Error {
  override readonly name = 'LlmTimeoutError';
  constructor(readonly timeoutMs: number) {
    super(`El LLM no respondió en ${timeoutMs} ms`);
  }
}

/** Error HTTP / red / autenticación del proveedor. */
export class LlmProviderError extends Error {
  override readonly name = 'LlmProviderError';
  constructor(
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/** El proveedor respondió, pero sin JSON utilizable (texto libre, rechazo, truncado). */
export class LlmInvalidOutputError extends Error {
  override readonly name = 'LlmInvalidOutputError';
}
