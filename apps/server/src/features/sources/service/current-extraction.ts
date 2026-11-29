/** @file Reads the extraction of the current source revision. */

import type { SourceId } from '@study/contracts';
import { useStore } from '@study/server';
import type { Transaction } from '@study/server';
import { Effect, Option } from 'effect';

import { CurrentExtractionStore } from '#server/features/sources/store/exact-extraction';
import { SourceStore } from '#server/features/sources/store/index';

export const makeCurrentExtraction = Effect.gen(function* () {
  const sources = yield* useStore(SourceStore);
  const current = yield* useStore(CurrentExtractionStore);

  return (input: Parameters<typeof current.findCurrentExtraction>[0]) =>
    sources
      .source(input.id)
      .pipe(Effect.andThen(current.findCurrentExtraction(input)), Effect.map(Option.getOrNull));
});

export function currentExtractionInTransaction(tx: Transaction, id: SourceId) {
  tx.store(SourceStore).source(id);

  return Option.getOrNull(tx.store(CurrentExtractionStore).findCurrentExtraction({ id }));
}
