/** @file Lists retained extractions for a source. */

import { useStore } from '@study/server';
import { Effect } from 'effect';

import { SourceExtractionsStore } from '#server/features/sources/store/exact-extraction';
import { SourceStore } from '#server/features/sources/store/index';

export const makeExtractions = Effect.gen(function* () {
  const sources = yield* useStore(SourceStore);
  const extractions = yield* useStore(SourceExtractionsStore);

  return (input: Parameters<typeof extractions.extractions>[0]) =>
    sources.source(input.sourceId).pipe(Effect.andThen(extractions.extractions(input)));
});
