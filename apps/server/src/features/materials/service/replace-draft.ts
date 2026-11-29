/** @file Replaces a draft after checking its exact evidence. */

import type { replaceDraftInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';

export function replaceDraft(value: typeof replaceDraftInputSchema.Type) {
  return transaction((tx) => {
    assertContentInputs(tx, value.inputs ?? []);

    return tx.store(MaterialsStore).replaceDraft(value);
  });
}
