/** @file Coordinates explicit history preview, acceptance, retry and guarded completion. */

import { StudyError } from '@study/contracts';
import type { ErrorKind } from '@study/contracts';
import type * as h from '@study/contracts';
import { atomic, impactToken, publicationAtomic } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { MaterialGenerationCleanupStore } from '#server/features/materials/store/generation-cleanup';
import {
  MaterialHistoryStore,
  MaterialHistoryPreviewStore,
  MaterialHistoryOwnershipStore,
  MaterialHistoryPublicationStore
} from '#server/features/materials/store/history';
import { Workflows } from '#server/features/workflows/index';

import { DeletionParticipants, retiredEventTypes } from './deletion.ts';
import type { DeletionWaiting, ParticipantSet } from './deletion.ts';

function preview(
  tx: Transaction,
  input: typeof h.historyScopeSchema.Type,
  participants: ParticipantSet
) {
  const base = tx.store(MaterialHistoryPreviewStore).materialHistoryPreview(input);

  const learning = participants.Learning.inspectMaterialHistory(tx, base.candidateIds);

  return {
    ...base,
    privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])],
    token: impactToken([base.token, learning.token])
  };
}

function emit(tx: Transaction, state: typeof h.historyPruneSchema.Type) {
  tx.emit({
    type: 'MaterialHistoryPruneRequested',
    eventId: `${state.operationId}/${state.attempt}`,
    causationId: null,
    correlationId: state.operationId,
    inputVersion: 1,
    depth: 0,
    operationId: state.operationId,
    attempt: state.attempt
  });
}

function requests(tx: Transaction, operationId: string) {
  return tx.store(MaterialHistoryOwnershipStore).materialHistoryOwnership({ operationId });
}

export function materialHistoryOperations(waiting: DeletionWaiting) {
  return {
    previewHistoryPrune: waiting(
      async (
        { participants: resolveParticipants, atomic },
        input: typeof h.historyScopeSchema.Type
      ) => {
        const participants = await resolveParticipants();

        return atomic((tx) => preview(tx, input, participants));
      }
    ),
    historyPrune: atomic((tx, input: typeof h.historyOperationKeySchema.Type) =>
      tx.store(MaterialHistoryStore).materialHistory(input)
    ),
    requestHistoryPrune: waiting(
      async (
        { participants: resolveParticipants, atomic },
        input: typeof h.requestHistoryPruneSchema.Type
      ) => {
        const participants = await resolveParticipants();

        return atomic((tx) => {
          const store = tx.store(MaterialHistoryStore);

          const previous = store.findMaterialHistory(input);

          if (Option.isSome(previous)) return store.accept(input);

          const current = preview(tx, input, participants);

          if (
            current.token !== input.token ||
            impactToken(current.candidateIds) !== impactToken(input.candidateIds)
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

          Workflows.retireCorrelations(tx, requests(tx, state.operationId), retiredEventTypes);

          emit(tx, state);

          return state;
        });
      }
    ),
    retryHistoryPrune: atomic((tx, input: typeof h.historyOperationKeySchema.Type) => {
      const old = tx.store(MaterialHistoryStore).materialHistory(input);

      const state = tx.store(MaterialHistoryStore).retry({
        ...input,
        pendingTerminal: Workflows.attemptTerminal(tx, old.operationId, old.attempt)
      });

      if (state.attempt !== old.attempt) emit(tx, state);

      return state;
    }),
    materialHistoryExecutions: atomic((tx, operationId: string) =>
      Workflows.retireCorrelations(tx, requests(tx, operationId), retiredEventTypes)
    ),
    finishMaterialHistory: (input: { operationId: string; attempt: number }) =>
      DeletionParticipants.use(
        publicationAtomic((tx, participants) => {
          const state = tx.store(MaterialHistoryStore).materialHistory(input);

          if (state.status === 'completed' || state.attempt !== input.attempt) return state;

          tx.store(MaterialGenerationCleanupStore).scrub({
            kind: 'history',
            id: input.operationId
          });

          participants.Learning.scrubMaterialHistory(tx, state.candidateIds);

          tx.store(MaterialHistoryStore).scrub(input);

          Workflows.scrubRetiredCorrelations(tx, requests(tx, input.operationId));

          return tx.store(MaterialHistoryStore).settle({ ...input, errorKind: null });
        })
      ),
    failMaterialHistory: atomic(
      (tx, input: { operationId: string; attempt: number; errorKind: ErrorKind }) =>
        tx.store(MaterialHistoryStore).settle(input)
    )
  };
}
