/** @file Records a failed deletion attempt. */

import type { ErrorKind } from '@study/contracts';
import type { MaterialId } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialDeletionStore } from '#server/features/materials/store/deletion';

export function failMaterialDeletion(input: {
  materialId: MaterialId;
  attempt: number;
  errorKind: ErrorKind;
}) {
  return transaction((tx) => tx.store(MaterialDeletionStore).settle(input));
}
