/** @file Owns deletion within this feature. */

import type { SourceId } from '@study/contracts';
import { atomic } from '@study/server';
import type { Waiting } from '@study/server';

import { SourcesStore } from '#server/features/sources/store/index';
import { Workflows } from '#server/features/workflows/index';

/** Interrupts the executions a committed retirement released. */
export const retiredExecutions = {
  interruptRetiredExecutions: Workflows.interruptRetiredExecutions
};

export type RetirementWaiting = Waiting<typeof retiredExecutions>;

export function sourceDeletionOperations(waiting: RetirementWaiting) {
  return {
    previewDeletion: atomic((tx, { id }: { id: SourceId }) =>
      tx.store(SourcesStore).sourceDeletion(id)
    ),
    deleteSource: waiting(
      async ({ atomic, interruptRetiredExecutions }, input: { id: SourceId }) => {
        const { deleted, executions } = atomic((tx) => {
          const store = tx.store(SourcesStore);
          const { ids } = store.sourceRetirement(input.id);
          const deleted = store.deleteSource(input.id);

          if (!deleted) return { deleted, executions: [] };

          const executions = Workflows.retireCorrelations(tx, ids, [
            'SourceProcessingRequested',
            'SourceCorrectionRequested',
            'SourceProcessingFailed',
            'SourceIndexed',
            'SourceProjectChanged'
          ]);

          Workflows.scrubRetiredCorrelations(tx, ids);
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

          return { deleted, executions };
        });

        await interruptRetiredExecutions(executions);

        return deleted;
      }
    )
  };
}
