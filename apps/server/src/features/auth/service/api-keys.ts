/** @file Owns api keys within this feature. */

import { StudyError, apiKeyInputSchema } from '@study/contracts';
import { atomic, getApiKeyProvider, invalid, providerCatalog } from '@study/server';
import { Schema } from 'effect';

import { ApiKeyStore } from '#server/features/auth/store/index';

export function authApiKeyOperations() {
  return {
    providers: atomic((tx) => {
      const keys = tx.store(ApiKeyStore).apiKeys(undefined);

      return providerCatalog().map((provider) => ({
        ...provider,
        configured: !!keys[provider.id]
      }));
    }),
    apiKey: atomic((tx, provider: string) => {
      getApiKeyProvider(provider);
      const key = tx.store(ApiKeyStore).apiKeys(undefined)[provider];

      if (!key) throw new StudyError('auth', 'AI provider API key is missing');

      return key;
    }),
    saveApiKey: atomic((tx, input: typeof apiKeyInputSchema.Type) => {
      if (!Schema.is(apiKeyInputSchema)(input)) invalid('Invalid API key');

      getApiKeyProvider(input.provider);
      tx.store(ApiKeyStore).saveApiKey(input);
    })
  };
}
