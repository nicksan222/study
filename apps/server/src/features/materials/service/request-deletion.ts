/** @file Accepts a verified deletion preview and records the retirement intent. */

import { StudyError } from '@study/contracts';
import type { requestMaterialDeletionSchema } from '@study/contracts';
import { transaction } from '@study/server';
import { Option } from 'effect';

import {
  MaterialDeletionStore,
  MaterialDeletionPreviewStore
} from '#server/features/materials/store/deletion';
import { MaterialDeletionOwnershipStore } from '#server/features/materials/store/deletion-ownership';
import { MaterialGenerationCleanupStore } from '#server/features/materials/store/generation-cleanup';
import { retireCorrelations } from '#server/features/workflows/index';

import {
  previewDeletionInTransaction,
  emitDeletionRequested,
  deletionCorrelations,
  retiredMaterialEvents,
  DeletionParticipants
} from './deletion-policy.ts';

export function requestDeletion(input: typeof requestMaterialDeletionSchema.Type) {
  return DeletionParticipants.use((participants) =>
    transaction((tx) => {
      const previous = tx.store(MaterialDeletionStore).findMaterialDeletion(input.materialId);

      if (
        Option.isNone(previous) &&
        previewDeletionInTransaction(tx, input.materialId, participants).token !== input.token
      )
        throw new StudyError('invalid_input', 'Deletion preview changed');

      const base = Option.isNone(previous)
        ? tx.store(MaterialDeletionPreviewStore).materialDeletionPreview(input.materialId)
        : null;

      const status = tx.store(MaterialDeletionStore).accept({
        ...input,
        token: base?.token ?? input.token,
        operationId: crypto.randomUUID()
      });

      if (Option.isSome(previous)) return status;

      const ownership = tx.store(MaterialDeletionOwnershipStore);

      tx.store(MaterialGenerationCleanupStore).prepare({
        kind: 'deletion',
        id: status.materialId
      });
      const learningIds = participants.Learning.prepareMaterialDeletion(tx, status.materialIds);

      ownership.retain({
        deletionId: status.materialId,
        requestIds: learningIds,
        kind: 'learning'
      });
      ownership.retain({
        deletionId: status.materialId,
        requestIds: ownership.materialDeletionOwnership(status.materialId).publicationIds,
        kind: 'publication'
      });

      retireCorrelations(tx, deletionCorrelations(tx, status.materialId), retiredMaterialEvents);
      emitDeletionRequested(tx, status);

      return status;
    })
  );
}
