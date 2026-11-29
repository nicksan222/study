/** @file Reorders materials attached to one note. */

import type { reorderInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function reorder(value: typeof reorderInputSchema.Type) {
  return transaction((tx) => tx.store(MaterialsStore).reorder(value));
}
