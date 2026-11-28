import Anthropic from '@anthropic-ai/sdk';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.validation.js';
import {
  AnthropicProvider,
  VOICE_INTENT_TOOL_NAME,
  supportsForcedToolChoice,
  type AnthropicMessagesClient,
} from './anthropic.provider.js';
import { GeminiProvider } from './gemini.provider.js';
import { createLlmProvider } from './llm-provider.factory.js';
import { LlmInvalidOutputError, LlmProviderError } from './llm-provider.interface.js';

const input = () => ({ systemPrompt: 'SYS', userPrompt: 'USER', signal: new AbortController().signal });
const intent = { intent: 'QUERY_BALANCE', confidence: 0.9 };

describe('GeminiProvider (fetch mockeado)', () => {
  const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('fuerza JSON estructurado con responseSchema y temperature 0', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify(intent) }] } }] }),
    );
    const provider = new GeminiProvider({ apiKey: 'k', model: 'gemini-x', fetchImpl });

    await expect(provider.extractIntent(input())).resolves.toEqual(intent);

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/models/gemini-x:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig).toMatchObject({ temperature: 0, responseMimeType: 'application/json' });
    expect(body.generationConfig.responseSchema.required).toContain('intent');
    expect(body.systemInstruction.parts[0].text).toBe('SYS');
  });

  it('JSON malformado -> LlmInvalidOutputError', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ candidates: [{ content: { parts: [{ text: '{"intent": ' }] } }] }),
    );
    await expect(new GeminiProvider({ apiKey: 'k', fetchImpl }).extractIntent(input())).rejects.toBeInstanceOf(
      LlmInvalidOutputError,
    );
  });

  it('HTTP 500 -> LlmProviderError', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: {} }, 500));
    await expect(new GeminiProvider({ apiKey: 'k', fetchImpl }).extractIntent(input())).rejects.toBeInstanceOf(
      LlmProviderError,
    );
  });

  it('sin API key -> no configurado', () => {
    expect(new GeminiProvider({}).isConfigured()).toBe(false);
  });
});

describe('AnthropicProvider (cliente SDK mockeado)', () => {
  function mockClient(response: Partial<Anthropic.Message> | Error) {
    const create = vi.fn();
    if (response instanceof Error) create.mockRejectedValue(response);
    else create.mockResolvedValue({ stop_reason: 'tool_use', ...response });
    return { client: { messages: { create } } as unknown as AnthropicMessagesClient, create };
  }

  it('usa tool_use strict con tool_choice forzado y sin temperature', async () => {
    const { client, create } = mockClient({
      content: [{ type: 'tool_use', id: 't1', name: VOICE_INTENT_TOOL_NAME, input: intent } as Anthropic.ToolUseBlock],
    });
    const provider = new AnthropicProvider({ client, model: 'claude-haiku-5-5', timeoutMs: 5000 });

    await expect(provider.extractIntent(input())).resolves.toEqual(intent);

    const body = create.mock.calls[0]![0];
    expect(body.tool_choice).toMatchObject({ type: 'tool', name: VOICE_INTENT_TOOL_NAME });
    expect(body.tools[0]).toMatchObject({ name: VOICE_INTENT_TOOL_NAME, strict: true });
    expect(body.tools[0].input_schema.additionalProperties).toBe(false);
    expect(body).not.toHaveProperty('temperature');
    expect(create.mock.calls[0]![1]).toHaveProperty('signal');
  });

  it('modelos sin tool_choice forzado usan auto + effort low', async () => {
    expect(supportsForcedToolChoice('claude-haiku-5-5')).toBe(true);
    expect(supportsForcedToolChoice('claude-opus-5-5')).toBe(false);
    const { client, create } = mockClient({
      content: [{ type: 'tool_use', id: 't1', name: VOICE_INTENT_TOOL_NAME, input: intent } as Anthropic.ToolUseBlock],
    });
    await new AnthropicProvider({ client, model: 'claude-sonnet-5-5', timeoutMs: 5000 }).extractIntent(input());
    expect(create.mock.calls[0]![0]).toMatchObject({ tool_choice: { type: 'auto' }, output_config: { effort: 'low' } });
  });

  it('respuesta sin tool_use -> LlmInvalidOutputError', async () => {
    const { client } = mockClient({ content: [{ type: 'text', text: 'hola', citations: null } as Anthropic.TextBlock] });
    await expect(
      new AnthropicProvider({ client, timeoutMs: 5000 }).extractIntent(input()),
    ).rejects.toBeInstanceOf(LlmInvalidOutputError);
  });

  it('error de API del SDK -> LlmProviderError con status', async () => {
    const apiError = new Anthropic.InternalServerError(529, { type: 'error' }, 'overloaded', new Headers());
    const { client } = mockClient(apiError);
    await expect(new AnthropicProvider({ client, timeoutMs: 5000 }).extractIntent(input())).rejects.toMatchObject({
      name: 'LlmProviderError',
      status: 529,
    });
  });
});

describe('createLlmProvider', () => {
  const config = (values: Partial<Env>) =>
    ({ get: (k: keyof Env) => ({ LLM_TIMEOUT_MS: 5000, ...values })[k] }) as unknown as ConfigService<Env, true>;

  it('selecciona según LLM_PROVIDER con modelo por defecto', () => {
    const gemini = createLlmProvider(config({ LLM_PROVIDER: 'gemini', LLM_API_KEY: 'k' }));
    expect(gemini).toBeInstanceOf(GeminiProvider);
    expect(gemini.model).toBe('gemini-3.5-flash-lite');

    const claude = createLlmProvider(config({ LLM_PROVIDER: 'anthropic', LLM_API_KEY: 'k', LLM_MODEL: 'claude-opus-5-5' }));
    expect(claude).toBeInstanceOf(AnthropicProvider);
    expect(claude.model).toBe('claude-opus-5-5');
    expect(claude.isConfigured()).toBe(true);
  });

  it('sin API key -> proveedor no configurado (degradación)', () => {
    expect(createLlmProvider(config({ LLM_PROVIDER: 'anthropic' })).isConfigured()).toBe(false);
  });
});
