/** @file Retires executions correlated with history pruning. */

import { transaction } from '@study/server';

import { retireCorrelations } from '#server/features/workflows/index';

import { retiredMaterialEvents } from './deletion-policy.ts';
import { historyRequests } from './history-policy.ts';

export function materialHistoryExecutions(operationId: string) {
  return transaction((tx) =>
    retireCorrelations(tx, historyRequests(tx, operationId), retiredMaterialEvents)
  );
}
