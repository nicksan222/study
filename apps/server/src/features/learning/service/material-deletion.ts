/** @file Public transaction participants keep learning persistence behind its owning feature. */

import type { MaterialId } from '@study/contracts';
import type { Transaction } from '@study/server';

import { LearningMaterialDeletionStore } from '#server/features/learning/store/material-deletion';

export function prepareMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]) {
  return tx.store(LearningMaterialDeletionStore).prepare(ids);
}

export function scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]) {
  tx.store(LearningMaterialDeletionStore).scrub(ids);
}
