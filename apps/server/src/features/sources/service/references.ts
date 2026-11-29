/** @file Looks up sources and filters them by project. */

import type { ProjectId, SourceId, sourcePageInputSchema } from '@study/contracts';
import { pageById, useStore } from '@study/server';
import type { Transaction } from '@study/server';

import { SourceStore } from '#server/features/sources/store/index';

export function* sourceReferenceOperations() {
  const store = yield* useStore(SourceStore);

  return {
    source: store.source,
    findSource: store.findSource,
    sources: (input: typeof sourcePageInputSchema.Type) => pageById(store.sources, input)
  };
}

export function belongsToProjectInTransaction(tx: Transaction, id: SourceId, projectId: ProjectId) {
  return tx.store(SourceStore).belongsToProject({ id, projectId });
}

export function sourceInTransaction(tx: Transaction, id: SourceId) {
  return tx.store(SourceStore).source(id);
}
