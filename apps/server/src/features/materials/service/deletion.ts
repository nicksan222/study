/** @file Reads the current state of one material deletion. */

import type { MaterialId } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialDeletionStore } from '#server/features/materials/store/deletion';

export function deletion({ materialId }: { materialId: MaterialId }) {
  return transaction((tx) => tx.store(MaterialDeletionStore).materialDeletion(materialId));
}
