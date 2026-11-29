/** @file Reads the state of a history pruning operation. */

import type { historyOperationKeySchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialHistoryStore } from '#server/features/materials/store/history';

export function historyPrune(input: typeof historyOperationKeySchema.Type) {
  return transaction((tx) => tx.store(MaterialHistoryStore).materialHistory(input));
}
