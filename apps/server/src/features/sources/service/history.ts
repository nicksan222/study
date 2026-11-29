/** @file Owns history within this feature. */

import type { sourceHistoryInputSchema, sourceHistoryRetireSchema } from '@study/contracts';
import { transaction, useStore } from '@study/server';
import { Effect } from 'effect';

import {
  SourceHistoryRetirementStore,
  SourceHistoryStore
} from '#server/features/sources/store/history';
import {
  retireCorrelations,
  scrubRetiredCorrelations,
  scrubRetiredCorrectionInputs,
  interruptRetiredExecutions
} from '#server/features/workflows/index';

export function* sourceHistoryOperations() {
  const histories = yield* useStore(SourceHistoryStore);

  return {
    previewHistory: (input: typeof sourceHistoryInputSchema.Type) => histories.sourceHistory(input),
    retireHistory: (input: typeof sourceHistoryRetireSchema.Type) =>
      transaction((tx) => {
        const preview = tx.store(SourceHistoryStore).sourceHistory(input);
        const { ids, inputIds } = tx
          .store(SourceHistoryRetirementStore)
          .retiredExtractionCorrelation({
            sourceId: input.sourceId,
            snapshotIds: preview.candidates.map((item) => item.snapshotId)
          });

        const executions = retireCorrelations(tx, ids, [
          'SourceProcessingRequested',
          'SourceCorrectionRequested',
          'SourceIndexed',
          'SourceProcessingFailed'
        ]);
        // The retained output's content-free SourceIndexed event must remain dispatchable.
        const inputs = retireCorrelations(tx, inputIds, ['SourceCorrectionRequested']);

        scrubRetiredCorrelations(tx, ids);
        scrubRetiredCorrectionInputs(tx, inputIds);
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
      }).pipe(
        Effect.tap(({ executions }) => interruptRetiredExecutions(executions)),
        Effect.map(({ result }) => result)
      )
  };
}
