/** @file Archives a material through the transaction-safe store action. */

import type { archiveInputSchema } from '@study/contracts';
import type { StoreResources } from '@study/server';

type Input = typeof archiveInputSchema.Type;

import { makeArchiveMaterial } from '#server/features/materials/store/archive-material';

export function makeArchive(resources: StoreResources) {
  const { setArchived } = makeArchiveMaterial(resources);
  const archive = (input: Input) => setArchived(input.id, true);

  return {
    archive
  };
}
