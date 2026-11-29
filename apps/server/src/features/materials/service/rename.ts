/** @file Renames a material through the owning store. */

import type { renameInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function rename(value: typeof renameInputSchema.Type) {
  return transaction((tx) => tx.store(MaterialsStore).rename(value));
}
