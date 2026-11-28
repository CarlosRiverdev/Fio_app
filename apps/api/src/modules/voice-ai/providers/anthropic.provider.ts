import Anthropic from '@anthropic-ai/sdk';
import { buildJsonSchema } from '../prompts/voice-intent.prompt.js';
import {
  LlmInvalidOutputError,
  LlmProviderError,
  LlmTimeoutError,
  type LlmExtractInput,
  type LlmProvider,
} from './llm-provider.interface.js';

export const ANTHROPIC_DEFAULT_MODEL = 'claude-haiku-5-5';
export const VOICE_INTENT_TOOL_NAME = 'extract_voice_intent';

/**
 * Modelos que rechazan tool_choice forzado ("tool"/"any") con 400. Con ellos se usa
 * tool_choice "auto" + strict + instrucción explícita, y effort "low" para latencia.
 */
const NO_FORCED_TOOL_CHOICE = [
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-fable-5-1',
  'claude-fable-5-2',
  'claude-mythos-5-1',
  'claude-mythos-5-2',
];

export function supportsForcedToolChoice(model: string): boolean {
  return !NO_FORCED_TOOL_CHOICE.some((m) => model.includes(m));
}

/** Subconjunto del cliente SDK que usamos (facilita mocks en tests). */
export type AnthropicMessagesClient = Pick<Anthropic, 'messages'>;

export interface AnthropicProviderOptions {
  apiKey?: string;
  model?: string;
  timeoutMs: number;
  /** Inyectable para tests (sin llamadas reales). */
  client?: AnthropicMessagesClient;
}

/**
 * Anthropic con el SDK oficial. Salida estructurada vía tool_use: un único tool
 * `extract_voice_intent` con `strict: true` (el input siempre cumple el esquema)
 * y tool_choice forzado a ese tool cuando el modelo lo admite.
 *
 * No se envía `temperature`: la API (versión 2026-10-21, la que usa el SDK 1.x) y
 * Claude Haiku 5.5 la rechazan con 400. El determinismo lo dan el esquema estricto y el prompt.
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic' as const;
  readonly model: string;
  private readonly client: AnthropicMessagesClient | null;
  private readonly tool: Anthropic.Tool;

  constructor(private readonly opts: AnthropicProviderOptions) {
    this.model = opts.model ?? ANTHROPIC_DEFAULT_MODEL;
    this.client =
      opts.client ??
      (opts.apiKey
        ? // Sin reintentos: el presupuesto de latencia es LLM_TIMEOUT_MS en total.
          new Anthropic({ apiKey: opts.apiKey, maxRetries: 0, timeout: opts.timeoutMs })
        : null);
    this.tool = {
      name: VOICE_INTENT_TOOL_NAME,
      description:
        'Registra la intención estructurada extraída de la transcripción dictada por el comerciante.',
      input_schema: buildJsonSchema() as Anthropic.Tool.InputSchema,
      strict: true,
    };
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  async extractIntent({ systemPrompt, userPrompt, signal }: LlmExtractInput): Promise<unknown> {
    if (!this.client) throw new LlmProviderError('Anthropic no configurado');
    const forced = supportsForcedToolChoice(this.model);

    let message: Anthropic.Message;
    try {
      message = await this.client.messages.create(
        {
          model: this.model,
          max_tokens: forced ? 1024 : 4096,
          system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
          messages: [
            {
              role: 'user',
              content: forced
                ? userPrompt
                : `${userPrompt}\n\nResponde llamando a la herramienta ${VOICE_INTENT_TOOL_NAME}.`,
            },
          ],
          tools: [this.tool],
          tool_choice: forced
            ? { type: 'tool', name: VOICE_INTENT_TOOL_NAME, disable_parallel_tool_use: true }
            : { type: 'auto', disable_parallel_tool_use: true },
          ...(forced ? {} : { output_config: { effort: 'low' as const } }),
        },
        { signal },
      );
    } catch (e) {
      if (e instanceof Anthropic.APIUserAbortError) throw e; // timeout del servicio
      if (e instanceof Anthropic.APIConnectionTimeoutError) throw new LlmTimeoutError(this.opts.timeoutMs);
      if (e instanceof Anthropic.APIError) {
        throw new LlmProviderError(`Anthropic ${e.status ?? 'conexión'}: ${e.name}`, e.status, { cause: e });
      }
      throw e;
    }

    if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
      throw new LlmInvalidOutputError(`Anthropic stop_reason=${message.stop_reason}`);
    }
    const block = message.content.find(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === VOICE_INTENT_TOOL_NAME,
    );
    if (!block) throw new LlmInvalidOutputError('Anthropic no devolvió tool_use');
    return block.input;
  }
}
