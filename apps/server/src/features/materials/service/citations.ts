/** @file Reads material citations and validates exact evidence before replacing them. */

import type { setCitationsInputSchema } from '@study/contracts';
import { transaction, useStore } from '@study/server';

import { MaterialCitationsStore, MaterialsStore } from '#server/features/materials/store/index';

import { assertContentCitation } from './content-inputs.ts';

export function* materialCitationOperations() {
  const citations = yield* useStore(MaterialCitationsStore);

  return {
    citations: citations.citations,
    setCitations: (value: typeof setCitationsInputSchema.Type) =>
      transaction((tx) => {
        for (const citation of value.citations) assertContentCitation(tx, citation);

        return tx.store(MaterialsStore).setCitations(value);
      })
  };
}
