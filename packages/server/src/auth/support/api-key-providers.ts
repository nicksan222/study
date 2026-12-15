import { inferenceKeyProviders } from '../../settings/entities/llm-settings.entity.ts';
import * as featureErrors from '../errors.ts';

type ApiKeyProvider = { readonly id: string; readonly name: string };

/** Providers a user may store an API key for; keys stay in the private credential scope. */
class ApiKeyProviders {
  constructor(readonly all: readonly ApiKeyProvider[]) {}

  get ids(): string[] {
    return this.all.map(({ id }) => id);
  }

  /** Rejects an id that names no API-key provider. */
  require(id: string): void {
    if (!this.all.some((provider) => provider.id === id))
      throw featureErrors.invalidInput('Unknown AI provider');
  }
}

export const apiKeyProviders = new ApiKeyProviders([
  { id: 'anthropic', name: 'Anthropic' },
  { id: 'google', name: 'Google Gemini' },
  { id: 'openrouter', name: 'OpenRouter' },
  { id: 'deepseek', name: 'DeepSeek' },
  { id: 'mistral', name: 'Mistral AI' },
  { id: 'groq', name: 'Groq' },
  { id: 'xai', name: 'xAI' },
  { id: 'together', name: 'Together AI' },
  { id: 'fireworks', name: 'Fireworks AI' },
  { id: 'cerebras', name: 'Cerebras' },
  ...Object.entries(inferenceKeyProviders).map(([id, name]) => ({ id, name }))
]);
