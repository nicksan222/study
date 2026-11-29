/** @file Retries history pruning once the prior execution can be superseded. */

import type { historyOperationKeySchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialHistoryStore } from '#server/features/materials/store/history';
import { correlatedExecutions } from '#server/features/workflows/index';

import { emitHistoryPruneRequested } from './history-policy.ts';

export function retryHistoryPrune(input: typeof historyOperationKeySchema.Type) {
  return transaction((tx) => {
    const old = tx.store(MaterialHistoryStore).materialHistory(input);

    const runs = correlatedExecutions(tx, old.operationId, `${old.operationId}/${old.attempt}`);

    const state = tx.store(MaterialHistoryStore).retry({
      ...input,
      pendingTerminal:
        runs.length > 0 && runs.every((r) => r.status === 'completed' || r.status === 'cancelled')
    });

    if (state.attempt !== old.attempt) emitHistoryPruneRequested(tx, state);

    return state;
  });
}
