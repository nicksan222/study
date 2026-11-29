/** @file Shares exact history preview, request correlation and event logic. */

import type { historyPruneSchema, historyScopeSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import {
  MaterialHistoryPreviewStore,
  MaterialHistoryOwnershipStore,
  historyHash
} from '#server/features/materials/store/history';

import type { ParticipantSet } from './deletion-policy.ts';

export function previewHistoryInTransaction(
  tx: Transaction,
  input: typeof historyScopeSchema.Type,
  participants: ParticipantSet
) {
  const base = tx.store(MaterialHistoryPreviewStore).materialHistoryPreview(input);

  const learning = participants.Learning.inspectMaterialHistory(tx, base.candidateIds);

  return {
    ...base,
    privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])],
    token: historyHash([base.token, learning.token])
  };
}

export function emitHistoryPruneRequested(tx: Transaction, state: typeof historyPruneSchema.Type) {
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

export function historyRequests(tx: Transaction, operationId: string) {
  return tx.store(MaterialHistoryOwnershipStore).materialHistoryOwnership({ operationId });
}
