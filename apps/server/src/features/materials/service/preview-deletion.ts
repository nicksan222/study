/** @file Previews exact material deletion with feature participants. */

import type { MaterialId } from '@study/contracts';
import { transaction } from '@study/server';

import { previewDeletionInTransaction, DeletionParticipants } from './deletion-policy.ts';

export function previewDeletion({ materialId }: { materialId: MaterialId }) {
  return DeletionParticipants.use((participants) =>
    transaction((tx) => previewDeletionInTransaction(tx, materialId, participants))
  );
}
