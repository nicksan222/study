/** @file Reads current and historical source extractions. */

import type { SourceId, exactExtractionInputSchema } from '@study/contracts';
import { useStore } from '@study/server';
import type { Transaction } from '@study/server';
import { Effect, Option } from 'effect';

import {
  CurrentExtractionStore,
  SourceExtractionsStore
} from '#server/features/sources/store/exact-extraction';
import {
  HistoricalDocumentStore,
  SourceDocumentStore,
  SourceStore
} from '#server/features/sources/store/index';

export function* sourceExtractionOperations() {
  const sources = yield* useStore(SourceStore);
  const extractions = yield* useStore(SourceExtractionsStore);
  const current = yield* useStore(CurrentExtractionStore);
  const documents = yield* useStore(SourceDocumentStore);
  const historical = yield* useStore(HistoricalDocumentStore);

  return {
    extraction: (input: typeof exactExtractionInputSchema.Type) =>
      sources.source(input.sourceId).pipe(Effect.andThen(extractions.extraction(input))),
    currentExtraction: (input: Parameters<typeof current.findCurrentExtraction>[0]) =>
      sources
        .source(input.id)
        .pipe(Effect.andThen(current.findCurrentExtraction(input)), Effect.map(Option.getOrNull)),
    extractions: (input: Parameters<typeof extractions.extractions>[0]) =>
      sources.source(input.sourceId).pipe(Effect.andThen(extractions.extractions(input))),
    sourceDocument: documents.sourceDocument,
    document: historical.document
  };
}

export function currentExtractionInTransaction(tx: Transaction, id: SourceId) {
  tx.store(SourceStore).source(id);

  return Option.getOrNull(tx.store(CurrentExtractionStore).findCurrentExtraction({ id }));
}

export function extractionInTransaction(
  tx: Transaction,
  input: typeof exactExtractionInputSchema.Type
) {
  tx.store(SourceStore).source(input.sourceId);

  return tx.store(SourceExtractionsStore).extraction(input);
}
