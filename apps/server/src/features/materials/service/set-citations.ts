/** @file Validates exact source passages before replacing version citations. */

import type { setCitationsInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

import { assertContentCitation } from './content-inputs.ts';

export function setCitations(value: typeof setCitationsInputSchema.Type) {
  return transaction((tx) => {
    for (const citation of value.citations) assertContentCitation(tx, citation);

    return tx.store(MaterialsStore).setCitations(value);
  });
}
