/** @file Registers API key providers and exposes their public metadata without private credentials. */

import { StudyError } from '@study/contracts';
import type { Effect } from 'effect';

import { createAnthropicModel } from './anthropic.ts';
import { compatibleProvider } from './compatible.ts';
import type { ApiKeyProvider } from './definition.ts';
import { createGoogleModel } from './google-model.ts';
import { requireAllowedAiModel } from './model-policy.ts';

export const apiKeyProviders: readonly ApiKeyProvider[] = [
  { id: 'anthropic', name: 'Anthropic', createModel: createAnthropicModel },
  { id: 'google', name: 'Google Gemini', createModel: createGoogleModel },
  compatibleProvider('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1'),
  compatibleProvider('deepseek', 'DeepSeek', 'https://api.deepseek.com'),
  compatibleProvider('mistral', 'Mistral AI', 'https://api.mistral.ai/v1'),
  compatibleProvider('groq', 'Groq', 'https://api.groq.com/openai/v1'),
  compatibleProvider('xai', 'xAI', 'https://api.x.ai/v1'),
  compatibleProvider('together', 'Together AI', 'https://api.together.xyz/v1', 'togetherai'),
  compatibleProvider(
    'fireworks',
    'Fireworks AI',
    'https://api.fireworks.ai/inference/v1',
    'fireworks-ai'
  ),
  compatibleProvider('cerebras', 'Cerebras', 'https://api.cerebras.ai/v1')
];

export function getApiKeyProvider(id: string): ApiKeyProvider {
  const provider = apiKeyProviders.find((entry) => entry.id === id);

  if (!provider) throw new StudyError('invalid_input', 'Unknown AI provider');

  return provider;
}

export function providerCatalog() {
  return apiKeyProviders.map(({ id, name }) => ({ id, name }));
}

/** Rejects disallowed models, then builds a model that resolves the key on each request. */
export function createApiKeyModel(
  provider: ApiKeyProvider,
  modelId: string,
  apiKey: Effect.Effect<string, StudyError>,
  fetch?: (...args: Parameters<typeof globalThis.fetch>) => ReturnType<typeof globalThis.fetch>
) {
  requireAllowedAiModel(modelId);

  return provider.createModel({ apiKey, modelId, fetch });
}
