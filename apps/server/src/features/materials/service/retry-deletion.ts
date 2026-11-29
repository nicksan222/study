/** @file Retries a deletion once the prior execution can be superseded. */

import type { MaterialId } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialDeletionStore } from '#server/features/materials/store/deletion';
import { correlatedExecutions } from '#server/features/workflows/index';

import { emitDeletionRequested } from './deletion-policy.ts';

export function retryDeletion({ materialId }: { materialId: MaterialId }) {
  return transaction((tx) => {
    const previous = tx.store(MaterialDeletionStore).materialDeletion(materialId);

    const runs = correlatedExecutions(
      tx,
      previous.operationId,
      `${previous.operationId}/${previous.attempt}`
    );

    const pendingTerminal =
      runs.length > 0 && runs.every((r) => r.status === 'completed' || r.status === 'cancelled');

    const status = tx.store(MaterialDeletionStore).retry({ materialId, pendingTerminal });

    if (status.attempt !== previous.attempt) emitDeletionRequested(tx, status);

    return status;
  });
}
