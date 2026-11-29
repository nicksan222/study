/** @file Creates a material version against its exact evidence. */

import type { createVersionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';
import { published } from './publication.ts';

export function createVersion(value: typeof createVersionInputSchema.Type) {
  return transaction((tx) => {
    assertContentInputs(tx, value.inputs ?? []);
    const result = tx.store(MaterialsStore).createVersion(value);

    published(tx, result);

    return result;
  });
}
