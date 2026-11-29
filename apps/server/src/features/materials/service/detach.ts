/** @file Detaches one material from one note. */

import type { detachInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

export function detach(value: typeof detachInputSchema.Type) {
  return transaction((tx) => tx.store(MaterialsStore).detach(value));
}
