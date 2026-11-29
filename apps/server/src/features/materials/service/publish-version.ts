/** @file Revalidates exact evidence before publishing a draft. */

import type { publishVersionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore, MaterialVersionsStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';
import { published } from './publication.ts';

export function publishVersion(value: typeof publishVersionInputSchema.Type) {
  return transaction((tx) => {
    const pending = tx.store(MaterialVersionsStore).materialVersion({ id: value.id });

    assertContentInputs(tx, pending.inputs);
    const result = tx.store(MaterialsStore).publishVersion(value);

    published(tx, result);

    return result;
  });
}
