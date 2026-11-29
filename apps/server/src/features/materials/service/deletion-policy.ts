/** @file Shares deletion participants, preview and retirement policy. */

import type { MaterialId, MaterialVersionId, materialDeletionSchema } from '@study/contracts';
import type { Transaction } from '@study/server';
import { CryptoHasher } from 'bun';
import { Context, Layer } from 'effect';

import { MaterialDeletionPreviewStore } from '#server/features/materials/store/deletion';
import { MaterialDeletionOwnershipStore } from '#server/features/materials/store/deletion-ownership';

type Inspect = { token: string; requestIds: readonly string[] };

export type ParticipantSet = {
  Learning: {
    inspectMaterialHistory: (tx: Transaction, ids: readonly MaterialVersionId[]) => Inspect;
    prepareMaterialHistory: (
      tx: Transaction,
      ids: readonly MaterialVersionId[]
    ) => readonly string[];
    scrubMaterialHistory: (tx: Transaction, ids: readonly MaterialVersionId[]) => void;

    prepareMaterialDeletion: (tx: Transaction, ids: readonly MaterialId[]) => readonly string[];
    scrubMaterialDeletion: (tx: Transaction, ids: readonly MaterialId[]) => void;
  };
};

export const DeletionParticipants = Context.Service<ParticipantSet>(
  'study/MaterialDeletionParticipants'
);

/** Runtime supplies public synchronous participants without reversing feature dependencies. */
export function deletionParticipantsLayer(participants: ParticipantSet) {
  return Layer.succeed(DeletionParticipants, participants);
}

export const retiredMaterialEvents = [
  'PracticeSlotRequested',
  'QuizAnswerSubmitted',
  'MaterialPublished',
  'MaterialGenerationRequested',
  'MaterialGenerationFailed'
] as const;

export function emitDeletionRequested(tx: Transaction, value: typeof materialDeletionSchema.Type) {
  tx.emit({
    type: 'MaterialDeletionRequested',
    eventId: `${value.operationId}/${value.attempt}`,
    causationId: null,
    correlationId: value.operationId,
    inputVersion: 1,
    depth: 0,
    materialId: value.materialId,
    attempt: value.attempt
  });
}

export function deletionCorrelations(tx: Transaction, id: MaterialId) {
  return tx.store(MaterialDeletionOwnershipStore).materialDeletionOwnership(id).requestIds;
}

export function previewDeletionInTransaction(
  tx: Transaction,
  materialId: MaterialId,
  participants: ParticipantSet
) {
  const base = tx.store(MaterialDeletionPreviewStore).materialDeletionPreview(materialId);

  const learning = participants.Learning.inspectMaterialHistory(tx, base.versionIds);

  return {
    ...base,
    token: new CryptoHasher('sha256')
      .update(JSON.stringify([base.token, learning.token]))
      .digest('hex'),
    privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])]
  };
}
