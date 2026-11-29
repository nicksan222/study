/** @file Scrubs and settles the current guarded history pruning attempt. */

import { publicationTransaction } from '@study/server';

import { MaterialGenerationCleanupStore } from '#server/features/materials/store/generation-cleanup';
import { MaterialHistoryStore } from '#server/features/materials/store/history';
import { scrubRetiredCorrelations } from '#server/features/workflows/index';

import { DeletionParticipants } from './deletion-policy.ts';
import { historyRequests } from './history-policy.ts';

export function finishMaterialHistory(input: { operationId: string; attempt: number }) {
  return DeletionParticipants.use((participants) =>
    publicationTransaction((tx) => {
      const state = tx.store(MaterialHistoryStore).materialHistory(input);

      if (state.status === 'completed' || state.attempt !== input.attempt) return state;

      tx.store(MaterialGenerationCleanupStore).scrub({
        kind: 'history',
        id: input.operationId
      });

      participants.Learning.scrubMaterialHistory(tx, state.candidateIds);

      tx.store(MaterialHistoryStore).scrub(input);

      scrubRetiredCorrelations(tx, historyRequests(tx, input.operationId));

      return tx.store(MaterialHistoryStore).settle({ ...input, errorKind: null });
    })
  );
}
