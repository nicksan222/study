/** @file Retires executions correlated with a material deletion. */

import type { MaterialId } from '@study/contracts';
import { transaction } from '@study/server';

import { retireCorrelations } from '#server/features/workflows/index';

import { deletionCorrelations, retiredMaterialEvents } from './deletion-policy.ts';

export function materialDeletionExecutions(id: MaterialId) {
  return transaction((tx) =>
    retireCorrelations(tx, deletionCorrelations(tx, id), retiredMaterialEvents)
  );
}
