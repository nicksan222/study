/** @file Pages through sources under the requested filters. */

import type { sourcePageInputSchema } from '@study/contracts';
import { pageById, useStore } from '@study/server';
import { Effect } from 'effect';

import { SourceStore } from '#server/features/sources/store/index';

export const makeListSources = Effect.gen(function* () {
  const store = yield* useStore(SourceStore);

  return (input: typeof sourcePageInputSchema.Type) => pageById(store.sources, input);
});
