/** @file Attaches a material to a note in the caller’s transaction. */

import type { attachInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function attachInTransaction(tx: Transaction, value: typeof attachInputSchema.Type) {
  return tx.store(MaterialsStore).attach(value);
}

export function attach(value: typeof attachInputSchema.Type) {
  return transaction((tx) => attachInTransaction(tx, value));
}
