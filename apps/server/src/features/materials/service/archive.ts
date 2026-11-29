/** @file Archives a material through the owning store. */

import type { archiveInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function archive(value: typeof archiveInputSchema.Type) {
  return transaction((tx) => tx.store(MaterialsStore).archive(value));
}
