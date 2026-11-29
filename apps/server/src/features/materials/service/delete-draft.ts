/** @file Removes a material draft through the owning store. */

import type { deleteDraftInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function deleteDraft(value: typeof deleteDraftInputSchema.Type) {
  return transaction((tx) => tx.store(MaterialsStore).deleteDraft(value));
}
