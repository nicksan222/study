/** @file Attaches, detaches and reorders materials within the caller's note. */

import type * as input from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function attachInTransaction(tx: Transaction, value: typeof input.attachInputSchema.Type) {
  return tx.store(MaterialsStore).attach(value);
}

export const materialAttachmentOperations = {
  attach: (value: typeof input.attachInputSchema.Type) =>
    transaction((tx) => attachInTransaction(tx, value)),
  detach: (value: typeof input.detachInputSchema.Type) =>
    transaction((tx) => tx.store(MaterialsStore).detach(value)),
  reorder: (value: typeof input.reorderInputSchema.Type) =>
    transaction((tx) => tx.store(MaterialsStore).reorder(value))
};
