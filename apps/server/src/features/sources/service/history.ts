/** @file Owns history within this feature. */

import type { sourceHistoryInputSchema, sourceHistoryRetireSchema } from '@study/contracts';
import { atomic } from '@study/server';
import type { Waiting } from '@study/server';

import {
  SourceHistoryRetirementStore,
  SourceHistoryStore
} from '#server/features/sources/store/history';
import { Workflows } from '#server/features/workflows/index';

import type { retiredExecutions } from './deletion.ts';

export function sourceHistoryOperations(waiting: Waiting<{ retired: typeof retiredExecutions }>) {
  return {
    previewHistory: atomic((tx, input: typeof sourceHistoryInputSchema.Type) =>
      tx.store(SourceHistoryStore).sourceHistory(input)
    ),
    retireHistory: waiting(
      async ({ atomic, retired }, input: typeof sourceHistoryRetireSchema.Type) => {
        const { result, executions } = atomic((tx) => {
          const preview = tx.store(SourceHistoryStore).sourceHistory(input);
          const { ids, inputIds } = tx
            .store(SourceHistoryRetirementStore)
            .retiredExtractionCorrelation({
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
          const result = tx.store(SourceHistoryStore).retireSourceHistory(input);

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

        await retired.interrupt(executions);

        return result;
      }
    )
  };
}
