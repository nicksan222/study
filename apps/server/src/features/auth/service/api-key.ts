/** @file Reads an API key for internal provider authorization. */

import { StudyError } from '@study/contracts';
import { getApiKeyProvider } from '@study/server';
import type { useStore } from '@study/server';
import { Effect } from 'effect';

import type { ApiKeyStore } from '#server/features/auth/store/index';

import { authFailure } from './errors.ts';

type KeyReads = Effect.Success<ReturnType<typeof useStore<typeof ApiKeyStore>>>;

export type ReadApiKeys = KeyReads['apiKeys'];

export function apiKey(read: ReadApiKeys) {
  return Effect.fnUntraced(function* (provider: string) {
    yield* Effect.try({ try: () => getApiKeyProvider(provider), catch: authFailure });
    const keys = yield* read(undefined);
    const key = keys[provider];

    return key ? key : yield* Effect.fail(new StudyError('auth', 'AI provider API key is missing'));
  });
}
