/** @file Restores an archived material through the owning store. */

import type { unarchiveInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function unarchive(value: typeof unarchiveInputSchema.Type) {
  return transaction((tx) => tx.store(MaterialsStore).unarchive(value));
}
