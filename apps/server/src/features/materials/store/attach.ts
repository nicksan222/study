/** @file Attaches a material to a project using the store’s transaction boundary. */

import type { attachInputSchema } from '@study/contracts';
import type { StoreResources } from '@study/server';

type Input = typeof attachInputSchema.Type;

import { makeNoteMembership } from '#server/features/materials/store/note-membership';

export function makeAttach(resources: StoreResources) {
  const { attachMaterialTransaction } = makeNoteMembership(resources);
  const attach = (input: Input) => {
    attachMaterialTransaction(input.noteId, input.materialId);

    return input;
  };

  return {
    attach
  };
}
