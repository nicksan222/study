/** @file Coordinates explicit history preview, acceptance, retry and guarded completion. */

import { StudyError } from '@study/contracts';
import type { ErrorKind } from '@study/contracts';
import type * as h from '@study/contracts';
import { atomic, impactToken, publicationAtomic } from '@study/server';
import type { Transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';
import { Workflows } from '#server/features/workflows/index';

import { DeletionParticipants, retiredEventTypes } from './deletion.ts';
import type { DeletionWaiting, ParticipantSet } from './deletion.ts';

function preview(
  tx: Transaction,
  input: typeof h.historyScopeSchema.Type,
  participants: ParticipantSet
) {
  const base = tx.store(MaterialsStore).historyPreview(input);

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
  return tx.store(MaterialsStore).historyRequestIds({ operationId });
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
      tx.store(MaterialsStore).historyPrune(input)
    ),
    requestHistoryPrune: waiting(
      async (
        { participants: resolveParticipants, atomic },
        input: typeof h.requestHistoryPruneSchema.Type
      ) => {
        const participants = await resolveParticipants();

        return atomic((tx) => {
          const store = tx.store(MaterialsStore);

          if (store.findHistoryPrune(input) !== undefined) return store.acceptHistoryPrune(input);

          const current = preview(tx, input, participants);

          if (
            current.token !== input.token ||
            impactToken(current.candidateIds) !== impactToken(input.candidateIds)
          )
            throw new StudyError('invalid_input', 'History preview changed');

          const state = store.acceptHistoryPrune(input);

          store.prepareGenerationCleanup({
            kind: 'history',
            id: state.operationId,
            versionIds: state.candidateIds
          });
          store.retainHistoryRequests({
            operationId: state.operationId,
            requestIds: store.historyPublicationIds(state.candidateIds),
            kind: 'publication'
          });

          const learningIds = participants.Learning.inspectMaterialHistory(
            tx,
            state.candidateIds
          ).requestIds;

          store.retainHistoryRequests({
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
      const old = tx.store(MaterialsStore).historyPrune(input);

      const state = tx.store(MaterialsStore).retryHistoryPrune({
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
          const state = tx.store(MaterialsStore).historyPrune(input);

          if (state.status === 'completed' || state.attempt !== input.attempt) return state;

          tx.store(MaterialsStore).scrubGenerationCleanup({
            kind: 'history',
            id: input.operationId
          });

          participants.Learning.scrubMaterialHistory(tx, state.candidateIds);

          tx.store(MaterialsStore).scrubHistory(input);

          Workflows.scrubRetiredCorrelations(tx, requests(tx, input.operationId));

          return tx.store(MaterialsStore).settleHistoryPrune({ ...input, errorKind: null });
        })
      ),
    failMaterialHistory: atomic(
      (tx, input: { operationId: string; attempt: number; errorKind: ErrorKind }) =>
        tx.store(MaterialsStore).settleHistoryPrune(input)
    )
  };
}
