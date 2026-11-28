import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.validation.js';
import { AnthropicProvider } from './anthropic.provider.js';
import { GeminiProvider } from './gemini.provider.js';
import { LLM_PROVIDER, type LlmProvider } from './llm-provider.interface.js';

/** Selecciona la estrategia según LLM_PROVIDER ('gemini' | 'anthropic'). */
export function createLlmProvider(config: ConfigService<Env, true>): LlmProvider {
  const provider = config.get('LLM_PROVIDER', { infer: true });
  const apiKey = config.get('LLM_API_KEY', { infer: true });
  const model = config.get('LLM_MODEL', { infer: true });
  const timeoutMs = config.get('LLM_TIMEOUT_MS', { infer: true });

  switch (provider) {
    case 'anthropic':
      return new AnthropicProvider({ apiKey, model, timeoutMs });
    case 'gemini':
      return new GeminiProvider({ apiKey, model });
    default: {
      const exhaustive: never = provider;
      throw new Error(`LLM_PROVIDER no soportado: ${String(exhaustive)}`);
    }
  }
}

export const llmProviderFactory: Provider = {
  provide: LLM_PROVIDER,
  inject: [ConfigService],
  useFactory: createLlmProvider,
};
