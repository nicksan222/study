/** @file Owns history within this feature. */

import type { sourceHistoryInputSchema, sourceHistoryRetireSchema } from '@study/contracts';
import { atomic } from '@study/server';

import { SourcesStore } from '#server/features/sources/store/index';
import { Workflows } from '#server/features/workflows/index';

import type { RetirementWaiting } from './deletion.ts';

export function sourceHistoryOperations(waiting: RetirementWaiting) {
  return {
    previewHistory: atomic((tx, input: typeof sourceHistoryInputSchema.Type) =>
      tx.store(SourcesStore).sourceHistory(input)
    ),
    retireHistory: waiting(
      async (
        { atomic, interruptRetiredExecutions },
        input: typeof sourceHistoryRetireSchema.Type
      ) => {
        const { result, executions } = atomic((tx) => {
          const store = tx.store(SourcesStore);
          const preview = store.sourceHistory(input);
          const { ids, inputIds } = store.retiredExtractionCorrelation({
            sourceId: input.sourceId,
            snapshotIds: preview.candidates.map((item) => item.snapshotId)
          });

          const executions = Workflows.retireCorrelations(tx, ids, [
            'SourceProcessingRequested',
            'SourceCorrectionRequested',
            'SourceIndexed',
            'SourceProcessingFailed'
          ]);
          // The retained output's content-free SourceIndexed event must remain dispatchable.
          const inputs = Workflows.retireCorrelations(tx, inputIds, ['SourceCorrectionRequested']);

          Workflows.scrubRetiredCorrelations(tx, ids);
          Workflows.scrubRetiredCorrectionInputs(tx, inputIds);
          const result = store.retireSourceHistory(input);

          if (result.candidates.length) {
            const eventId = crypto.randomUUID();

            tx.emit({
              type: 'SourceHistoryPruned',
              eventId,
              causationId: null,
              correlationId: eventId,
              inputVersion: 1,
              depth: 0,
              sourceId: input.sourceId,
              snapshotIds: result.candidates.map((item) => item.snapshotId)
            });
          }

          return { result, executions: [...new Set([...executions, ...inputs])] };
        });

        await interruptRetiredExecutions(executions);

        return result;
      }
    )
  };
}
