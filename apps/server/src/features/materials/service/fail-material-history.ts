/** @file Records a failed history pruning attempt. */

import type { ErrorKind } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialHistoryStore } from '#server/features/materials/store/history';

export function failMaterialHistory(input: {
  operationId: string;
  attempt: number;
  errorKind: ErrorKind;
}) {
  return transaction((tx) => tx.store(MaterialHistoryStore).settle(input));
}
