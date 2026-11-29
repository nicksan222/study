/** @file Creates a material after checking its exact evidence. */

import type { createInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';
import { published } from './publication.ts';

export function create(value: typeof createInputSchema.Type) {
  return transaction((tx) => {
    assertContentInputs(tx, value.inputs ?? [], value.projectId);
    const result = tx.store(MaterialsStore).create(value);

    published(tx, result.version);

    return result;
  });
}
