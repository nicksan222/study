/** @file Reads the extraction identified by an exact source, revision, and snapshot. */

import type { exactExtractionInputSchema } from '@study/contracts';
import { useStore } from '@study/server';
import type { Transaction } from '@study/server';
import { Effect } from 'effect';

import { SourceExtractionsStore } from '#server/features/sources/store/exact-extraction';
import { SourceStore } from '#server/features/sources/store/index';

export const makeExtraction = Effect.gen(function* () {
  const sources = yield* useStore(SourceStore);
  const extractions = yield* useStore(SourceExtractionsStore);

  return (input: typeof exactExtractionInputSchema.Type) =>
    sources.source(input.sourceId).pipe(Effect.andThen(extractions.extraction(input)));
});

export function extractionInTransaction(
  tx: Transaction,
  input: typeof exactExtractionInputSchema.Type
) {
  tx.store(SourceStore).source(input.sourceId);

  return tx.store(SourceExtractionsStore).extraction(input);
}
