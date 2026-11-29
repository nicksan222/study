/** @file Updates the description of a material. */

import type { updateDescriptionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function updateDescription(value: typeof updateDescriptionInputSchema.Type) {
  return transaction((tx) => tx.store(MaterialsStore).updateDescription(value));
}
