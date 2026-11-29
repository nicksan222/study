/** @file Scrubs and settles the current guarded deletion attempt. */

import type { MaterialId } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { MaterialDeletionStore } from '#server/features/materials/store/deletion';
import { MaterialGenerationCleanupStore } from '#server/features/materials/store/generation-cleanup';
import { scrubRetiredCorrelations } from '#server/features/workflows/index';

import { deletionCorrelations, DeletionParticipants } from './deletion-policy.ts';

export function finishMaterialDeletion(input: { materialId: MaterialId; attempt: number }) {
  return DeletionParticipants.use((participants) =>
    publicationTransaction((tx) => {
      const status = tx.store(MaterialDeletionStore).materialDeletion(input.materialId);

      if (status.status === 'completed' || status.attempt !== input.attempt) return status;

      tx.store(MaterialGenerationCleanupStore).scrub({
        kind: 'deletion',
        id: status.materialId
      });

      participants.Learning.scrubMaterialDeletion(tx, status.materialIds);

      tx.store(MaterialDeletionStore).scrub(status.materialId);

      scrubRetiredCorrelations(tx, deletionCorrelations(tx, status.materialId));

      return tx.store(MaterialDeletionStore).settle({ ...input, errorKind: null });
    })
  );
}
