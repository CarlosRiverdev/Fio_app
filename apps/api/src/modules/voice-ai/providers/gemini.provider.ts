import { buildGeminiResponseSchema } from '../prompts/voice-intent.prompt.js';
import {
  LlmInvalidOutputError,
  LlmProviderError,
  type LlmExtractInput,
  type LlmProvider,
} from './llm-provider.interface.js';

export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export interface GeminiProviderOptions {
  apiKey?: string;
  model?: string;
  /** Inyectable para tests (sin llamadas reales). */
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

interface GeminiResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
  promptFeedback?: { blockReason?: string };
}

/**
 * Gemini vía REST (fetch nativo, cero dependencias). Fuerza JSON estructurado con
 * responseMimeType "application/json" + responseSchema y temperature 0.
 */
export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini' as const;
  readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly responseSchema = buildGeminiResponseSchema();

  constructor(private readonly opts: GeminiProviderOptions) {
    this.model = opts.model ?? GEMINI_DEFAULT_MODEL;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.baseUrl = opts.baseUrl ?? GEMINI_BASE_URL;
  }

  isConfigured(): boolean {
    return Boolean(this.opts.apiKey);
  }

  async extractIntent({ systemPrompt, userPrompt, signal }: LlmExtractInput): Promise<unknown> {
    const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.opts.apiKey ?? '' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 1024,
            responseMimeType: 'application/json',
            responseSchema: this.responseSchema,
          },
        }),
      });
    } catch (e) {
      if (signal.aborted) throw e; // el servicio lo reporta como timeout
      throw new LlmProviderError(`Gemini: fallo de red (${(e as Error).name})`, undefined, { cause: e });
    }

    if (!res.ok) {
      throw new LlmProviderError(`Gemini HTTP ${res.status}`, res.status);
    }

    const data = (await res.json()) as GeminiResponse;
    const candidate = data.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
      .filter((p) => typeof p.text === 'string' && !p.thought)
      .map((p) => p.text)
      .join('');
    if (!text) {
      const reason = data.promptFeedback?.blockReason ?? candidate?.finishReason ?? 'sin contenido';
      throw new LlmInvalidOutputError(`Gemini sin JSON (${reason})`);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new LlmInvalidOutputError('Gemini devolvió JSON malformado');
    }
  }
}

