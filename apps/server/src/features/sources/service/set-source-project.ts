/** @file Moves a source and publishes project and index updates together. */

import type { setSourceProjectInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { SourceProcessingStore, SourceStore } from '#server/features/sources/store/index';

export function setSourceProject(input: typeof setSourceProjectInputSchema.Type) {
  return transaction((tx) => {
    const store = tx.store(SourceStore);
    const before = store.source(input.id);
    const source = store.setSourceProject(input);
    const state = tx.store(SourceProcessingStore).sourceProcessing(input.id);

    if (before.projectId === input.projectId) return source;

    const projectEventId = crypto.randomUUID();

    tx.emit({
      type: 'SourceProjectChanged',
      eventId: projectEventId,
      causationId: null,
      correlationId: projectEventId,
      inputVersion: state.revision,
      depth: 0,
      sourceId: input.id
    });

    if (state.documentId === null) return source;

    const indexEventId = crypto.randomUUID();

    tx.emit({
      type: 'SourceIndexed',
      eventId: indexEventId,
      causationId: null,
      correlationId: indexEventId,
      inputVersion: state.revision,
      depth: 0,
      projectId: input.projectId,
      sourceId: input.id,
      documentId: state.documentId
    });

    return source;
  });
}
