/** @file Exposes synchronous Learning participants for exact Material history cleanup. */

import type { historyVersionIdsSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { LearningMaterialHistoryStore } from '#server/features/learning/store/material-history';

export function prepareMaterialHistory(tx: Transaction, ids: typeof historyVersionIdsSchema.Type) {
  return tx.store(LearningMaterialHistoryStore).prepare(ids);
}

export function scrubMaterialHistory(tx: Transaction, ids: typeof historyVersionIdsSchema.Type) {
  tx.store(LearningMaterialHistoryStore).scrub(ids);
}

export function inspectMaterialHistory(tx: Transaction, ids: typeof historyVersionIdsSchema.Type) {
  return tx.store(LearningMaterialHistoryStore).learningMaterialHistory(ids);
}
