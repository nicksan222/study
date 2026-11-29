/** @file Lists provider availability without exposing API keys. */

import { providerCatalog } from '@study/server';
import { Effect } from 'effect';

import type { ReadApiKeys } from './api-key.ts';

export function providers(read: ReadApiKeys) {
  return () =>
    read(undefined).pipe(
      Effect.map((keys) =>
        providerCatalog().map((provider) => ({ ...provider, configured: !!keys[provider.id] }))
      )
    );
}
