/** @file Owns deletion within this feature. */

import type { SourceId } from '@study/contracts';
import { transaction } from '@study/server';
import { Effect } from 'effect';

import { SourceStore } from '#server/features/sources/store/index';
import {
  SourceDeletionPreviewStore,
  SourceRetirementStore
} from '#server/features/sources/store/retirement';
import {
  retireCorrelations,
  scrubRetiredCorrelations,
  interruptRetiredExecutions
} from '#server/features/workflows/index';

export function sourceDeletionOperations() {
  return {
    previewDeletion: ({ id }: { id: SourceId }) =>
      transaction((tx) => tx.store(SourceDeletionPreviewStore).sourceDeletion(id)),
    deleteSource: (input: { id: SourceId }) =>
      transaction((tx) => {
        const { ids } = tx.store(SourceRetirementStore).sourceRetirement(input.id);
        const deleted = tx.store(SourceStore).deleteSource(input.id);
        const executions = deleted
          ? retireCorrelations(tx, ids, [
              'SourceProcessingRequested',
              'SourceCorrectionRequested',
              'SourceProcessingFailed',
              'SourceIndexed',
              'SourceProjectChanged'
            ])
          : [];

        if (deleted) scrubRetiredCorrelations(tx, ids);

        if (deleted) {
          const eventId = crypto.randomUUID();

          tx.emit({
            type: 'SourceDeleted',
            eventId,
            causationId: null,
            correlationId: eventId,
            inputVersion: 1,
            depth: 0,
            sourceId: input.id
          });
        }

        return { deleted, executions };
      }).pipe(
        Effect.tap(({ executions }) => interruptRetiredExecutions(executions)),
        Effect.map(({ deleted }) => deleted)
      )
  };
}
