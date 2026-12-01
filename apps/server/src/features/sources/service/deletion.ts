/** @file Owns deletion within this feature. */

import type { SourceId } from '@study/contracts';
import { atomic } from '@study/server';
import type { Waiting } from '@study/server';
import { Effect } from 'effect';

import { SourceStore } from '#server/features/sources/store/index';
import {
  SourceDeletionPreviewStore,
  SourceRetirementStore
} from '#server/features/sources/store/retirement';
import { Workflows } from '#server/features/workflows/index';

/** Interrupts the executions a committed retirement released. */
export const retiredExecutions = Effect.succeed({
  interrupt: Workflows.interruptRetiredExecutions
});

export function sourceDeletionOperations(waiting: Waiting<{ retired: typeof retiredExecutions }>) {
  return {
    previewDeletion: atomic((tx, { id }: { id: SourceId }) =>
      tx.store(SourceDeletionPreviewStore).sourceDeletion(id)
    ),
    deleteSource: waiting(async ({ atomic, retired }, input: { id: SourceId }) => {
      const { deleted, executions } = atomic((tx) => {
        const { ids } = tx.store(SourceRetirementStore).sourceRetirement(input.id);
        const deleted = tx.store(SourceStore).deleteSource(input.id);
        const executions = deleted
          ? Workflows.retireCorrelations(tx, ids, [
              'SourceProcessingRequested',
              'SourceCorrectionRequested',
              'SourceProcessingFailed',
              'SourceIndexed',
              'SourceProjectChanged'
            ])
          : [];

        if (deleted) Workflows.scrubRetiredCorrelations(tx, ids);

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
      });

      await retired.interrupt(executions);

      return deleted;
    })
  };
}
