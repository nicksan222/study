/** @file Validates API key input and changes credentials transactionally. */

import { apiKeyInputSchema } from '@study/contracts';
import { getApiKeyProvider, transaction } from '@study/server';
import { Effect, Schema } from 'effect';

import { ApiKeyStore } from '#server/features/auth/store/index';

import { authFailure, invalid } from './errors.ts';

export const saveApiKey = Effect.fnUntraced(function* (input: typeof apiKeyInputSchema.Type) {
  if (!Schema.is(apiKeyInputSchema)(input)) return yield* Effect.fail(invalid('Invalid API key'));

  yield* Effect.try({ try: () => getApiKeyProvider(input.provider), catch: authFailure });
  yield* transaction((tx) => tx.store(ApiKeyStore).saveApiKey(input));
});
