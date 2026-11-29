/** @file Accepts a verified history preview and records the retirement intent. */

import { StudyError } from '@study/contracts';
import type { requestHistoryPruneSchema } from '@study/contracts';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { MaterialGenerationCleanupStore } from '#server/features/materials/store/generation-cleanup';
import {
  MaterialHistoryStore,
  MaterialHistoryPublicationStore,
  historyHash
} from '#server/features/materials/store/history';
import { retireCorrelations } from '#server/features/workflows/index';

import { DeletionParticipants, retiredMaterialEvents } from './deletion-policy.ts';
import {
  previewHistoryInTransaction,
  emitHistoryPruneRequested,
  historyRequests
} from './history-policy.ts';

export function requestHistoryPrune(input: typeof requestHistoryPruneSchema.Type) {
  return DeletionParticipants.use((participants) =>
    transaction((tx) => {
      const store = tx.store(MaterialHistoryStore);

      const previous = store.findMaterialHistory(input);

      if (Option.isSome(previous)) return store.accept(input);

      const current = previewHistoryInTransaction(tx, input, participants);

      if (
        current.token !== input.token ||
        historyHash(current.candidateIds) !== historyHash(input.candidateIds)
      )
        throw new StudyError('invalid_input', 'History preview changed');

      const state = store.accept(input);

      tx.store(MaterialGenerationCleanupStore).prepare({
        kind: 'history',
        id: state.operationId,
        versionIds: state.candidateIds
      });
      store.retain({
        operationId: state.operationId,
        requestIds: tx
          .store(MaterialHistoryPublicationStore)
          .materialHistoryPublication(state.candidateIds),
        kind: 'publication'
      });

      const learningIds = participants.Learning.inspectMaterialHistory(
        tx,
        state.candidateIds
      ).requestIds;

      store.retain({
        operationId: state.operationId,
        requestIds: learningIds,
        kind: 'learning'
      });

      participants.Learning.prepareMaterialHistory(tx, state.candidateIds);

      retireCorrelations(tx, historyRequests(tx, state.operationId), retiredMaterialEvents);

      emitHistoryPruneRequested(tx, state);

      return state;
    })
  );
}
