import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_VOICE_TIMEZONE,
  VOICE_MIN_CONFIDENCE,
  VoiceFallbackCode,
  VoiceIntentOutputSchema,
  VoiceIntentType,
  VoiceParseStatus,
  computeDebtStatus,
  isValidTimeZone,
  type ParseVoiceRequest,
  type ParseVoiceResponse,
  type VoiceIntentOutput,
  type VoiceMatchedClient,
} from '@fio/shared';
import type { Env } from '../../config/env.validation.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { VOICE_INTENT_SYSTEM_PROMPT, buildVoiceIntentUserPrompt } from './prompts/voice-intent.prompt.js';
import {
  LLM_PROVIDER,
  LlmInvalidOutputError,
  LlmTimeoutError,
  type LlmProvider,
} from './providers/llm-provider.interface.js';
import { matchClients, type ClientMatchResult, type MatchableClient } from './utils/client-matcher.util.js';
import { addDaysIso, toLocalIsoDate, weekdayEs } from './utils/voice-date.util.js';

/** Tope de clientes leídos para el matching (consulta ligera, en memoria). */
const MAX_CLIENTS_FOR_MATCHING = 2000;
/** Con catálogos pequeños se envían los nombres al LLM para mejorar la grafía. */
const MAX_CLIENT_NAMES_IN_PROMPT = 30;

const REQUIRED_FIELDS: Record<VoiceIntentOutput['intent'], (keyof VoiceIntentOutput)[]> = {
  CREATE_FIO: ['clientName', 'amount'],
  REGISTER_PAYMENT: ['clientName', 'amount'],
  SEND_REMINDER: ['clientName'],
  QUERY_BALANCE: [],
  UNKNOWN: [],
};
const KNOWN_MISSING_FIELDS = new Set(['clientName', 'amount', 'dueDate', 'paymentMethod']);

const FALLBACK_MESSAGES: Record<VoiceFallbackCode, string> = {
  LLM_NOT_CONFIGURED: 'El asistente de voz no está configurado. Completa el formulario manualmente.',
  LLM_TIMEOUT: 'El asistente tardó demasiado en responder. Completa el formulario manualmente.',
  LLM_PROVIDER_ERROR: 'El asistente de voz no está disponible en este momento. Completa el formulario manualmente.',
  LLM_INVALID_OUTPUT: 'No se pudo interpretar lo dictado. Revisa el texto y completa el formulario manualmente.',
  LOW_CONFIDENCE: 'No estoy seguro de haber entendido bien. Revisa los datos sugeridos antes de confirmar.',
  UNKNOWN_INTENT: 'No reconocí qué operación quieres hacer. Elige la acción y completa el formulario.',
};

const NO_MATCH: ClientMatchResult = { matchedClients: [], suggestedClientId: null, isNewClientSuggested: false };

/**
 * Interpreta transcripciones de voz -> borrador prellenado (ParseVoiceResponse).
 * NUNCA crea fíos ni abonos (RF-05.4): sólo lee y devuelve datos para confirmar.
 * Nunca lanza 500 por culpa del LLM: degrada a UNAVAILABLE / LOW_CONFIDENCE.
 */
@Injectable()
export class VoiceAiService {
  private readonly logger = new Logger(VoiceAiService.name);
  private readonly timeoutMs: number;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    config: ConfigService<Env, true>,
  ) {
    this.timeoutMs = config.get('LLM_TIMEOUT_MS', { infer: true });
  }

  async parse(businessId: string, dto: ParseVoiceRequest): Promise<ParseVoiceResponse> {
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);
    const { transcript } = dto;

    if (!this.llm.isConfigured()) {
      return this.degraded(transcript, VoiceParseStatus.UNAVAILABLE, VoiceFallbackCode.LLM_NOT_CONFIGURED, elapsed());
    }

    // 1. Una sola consulta ligera: configuración del negocio + clientes activos (aislado por tenant).
    const business = await this.prisma.business.findFirst({
      where: { id: businessId, isActive: true },
      select: {
        currency: true,
        timezone: true,
        defaultTermDays: true,
        alertDaysBeforeDue: true,
        clients: {
          where: { businessId, isActive: true },
          select: {
            id: true,
            name: true,
            phoneCountryCode: true,
            phoneNumber: true,
            balance: true,
            oldestDueDate: true,
            termDays: true,
          },
          orderBy: { lastMovementAt: { sort: 'desc', nulls: 'last' } },
          take: MAX_CLIENTS_FOR_MATCHING,
        },
      },
    });
    if (!business) throw new NotFoundException('Negocio no encontrado');

    const clients: MatchableClient[] = business.clients.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phoneNumber ? `${c.phoneCountryCode ?? ''}${c.phoneNumber}` : null,
      balance: c.balance.toFixed(2),
    }));

    // 2. Prompt con la fecha local del negocio.
    const timezone =
      dto.timezone ?? (isValidTimeZone(business.timezone) ? business.timezone : DEFAULT_VOICE_TIMEZONE);
    const now = dto.nowIso ? new Date(dto.nowIso) : new Date();
    const today = toLocalIsoDate(now, timezone);
    const userPrompt = buildVoiceIntentUserPrompt({
      transcript,
      today,
      weekday: weekdayEs(now, timezone),
      timezone,
      currency: business.currency,
      defaultTermDays: business.defaultTermDays,
      knownClientNames: clients.length <= MAX_CLIENT_NAMES_IN_PROMPT ? clients.map((c) => c.name) : [],
    });

    // 3. LLM con timeout estricto.
    let raw: unknown;
    const llmStartedAt = performance.now();
    try {
      raw = await this.callWithTimeout(userPrompt);
    } catch (e) {
      const code =
        e instanceof LlmTimeoutError
          ? VoiceFallbackCode.LLM_TIMEOUT
          : e instanceof LlmInvalidOutputError
            ? VoiceFallbackCode.LLM_INVALID_OUTPUT
            : VoiceFallbackCode.LLM_PROVIDER_ERROR;
      // Sin contenido del dictado en logs (privacidad).
      this.logger.warn(
        `voice-ai ${this.llm.name}/${this.llm.model} falló (${code}): ${(e as Error).message} ` +
          `[${Math.round(performance.now() - llmStartedAt)} ms, ${transcript.length} chars]`,
      );
      const status =
        code === VoiceFallbackCode.LLM_INVALID_OUTPUT ? VoiceParseStatus.LOW_CONFIDENCE : VoiceParseStatus.UNAVAILABLE;
      return this.degraded(transcript, status, code, elapsed());
    }

    // 4. Validación estricta del contrato.
    const result = VoiceIntentOutputSchema.safeParse(normalizeRawOutput(raw));
    if (!result.success) {
      this.logger.warn(
        `voice-ai salida inválida de ${this.llm.name}: ${result.error.issues
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ')}`,
      );
      return this.degraded(transcript, VoiceParseStatus.LOW_CONFIDENCE, VoiceFallbackCode.LLM_INVALID_OUTPUT, elapsed());
    }
    const parsed = postProcess(result.data, today, business.defaultTermDays);
    const dueDateFromDefault =
      parsed.intent === VoiceIntentType.CREATE_FIO &&
      result.data.dueDate === null &&
      result.data.dueDaysOffset === null &&
      parsed.dueDate !== null;

    // 5. Matching difuso en backend (no infla tokens con catálogos grandes) y
    //    enriquecimiento con saldo/estado/teléfono para que la UI no repita consultas.
    const core = parsed.clientName ? matchClients(parsed.clientName, clients) : NO_MATCH;
    const rows = new Map(business.clients.map((c) => [c.id, c]));
    const alertDays = business.alertDaysBeforeDue ?? 3;
    const matchedClients: VoiceMatchedClient[] = core.matchedClients.map((m) => {
      const row = rows.get(m.id);
      const oldestDueDate = row?.oldestDueDate ? row.oldestDueDate.toISOString().slice(0, 10) : null;
      return {
        ...m,
        phoneCountryCode: row?.phoneCountryCode ?? null,
        phoneNumber: row?.phoneNumber ?? null,
        status: computeDebtStatus({ balance: m.balance, oldestDueDate }, today, alertDays),
        oldestDueDate,
        termDays: row?.termDays ?? null,
      };
    });
    const match = { ...core, matchedClients };

    // 6. Estado final.
    let fallbackCode: VoiceFallbackCode | null = null;
    if (parsed.intent === VoiceIntentType.UNKNOWN) fallbackCode = VoiceFallbackCode.UNKNOWN_INTENT;
    else if (parsed.confidence < VOICE_MIN_CONFIDENCE) fallbackCode = VoiceFallbackCode.LOW_CONFIDENCE;

    return {
      status: fallbackCode ? VoiceParseStatus.LOW_CONFIDENCE : VoiceParseStatus.OK,
      transcript,
      parsed,
      ...match,
      fallbackCode,
      fallbackReason: fallbackCode ? FALLBACK_MESSAGES[fallbackCode] : null,
      latencyMs: elapsed(),
      dueDateFromDefault,
      requiresConfirmation: true,
    };
  }

  private async callWithTimeout(userPrompt: string): Promise<unknown> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new LlmTimeoutError(this.timeoutMs));
      }, this.timeoutMs);
    });
    try {
      return await Promise.race([
        this.llm.extractIntent({
          systemPrompt: VOICE_INTENT_SYSTEM_PROMPT,
          userPrompt,
          signal: controller.signal,
        }),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private degraded(
    transcript: string,
    status: ParseVoiceResponse['status'],
    code: VoiceFallbackCode,
    latencyMs: number,
  ): ParseVoiceResponse {
    return {
      status,
      transcript,
      parsed: null,
      matchedClients: [],
      suggestedClientId: null,
      isNewClientSuggested: false,
      fallbackCode: code,
      fallbackReason: FALLBACK_MESSAGES[code],
      latencyMs,
      dueDateFromDefault: false,
      requiresConfirmation: true,
    };
  }
}

/**
 * Tolerancia mínima y SIN pérdida de precisión antes de validar:
 * - amount numérico (algunos modelos lo emiten así) -> string si tiene ≤ 2 decimales.
 * - amount "150,50" (coma decimal) -> "150.50".
 * Todo lo demás lo decide Zod.
 */
export function normalizeRawOutput(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const out: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  const amount = out.amount;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    out.amount = String(amount); // si tiene >2 decimales, Zod lo rechaza (no se redondea)
  } else if (typeof amount === 'string' && /^\s*\d+,\d{1,2}\s*$/.test(amount)) {
    out.amount = amount.trim().replace(',', '.');
  }
  return out;
}

/** Completa vencimiento y recalcula missingFields de forma determinista. */
export function postProcess(
  parsed: VoiceIntentOutput,
  today: string,
  defaultTermDays: number,
): VoiceIntentOutput {
  const out = { ...parsed };

  if (out.intent === VoiceIntentType.CREATE_FIO) {
    if (out.dueDaysOffset !== null) {
      // Aritmética de fechas en backend: más fiable que la del LLM.
      out.dueDate = addDaysIso(today, out.dueDaysOffset);
    } else if (out.dueDate === null && defaultTermDays > 0) {
      out.dueDate = addDaysIso(today, defaultTermDays);
    }
  }

  const missing = new Set<string>();
  for (const f of out.missingFields) {
    if (KNOWN_MISSING_FIELDS.has(f) && out[f as keyof VoiceIntentOutput] === null) missing.add(f);
  }
  for (const f of REQUIRED_FIELDS[out.intent]) {
    if (out[f] === null) missing.add(f);
  }
  out.missingFields = [...missing];
  return out;
}
