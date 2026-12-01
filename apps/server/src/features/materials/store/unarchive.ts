/** @file Restores an archived material to the active project list. */

import type { unarchiveInputSchema } from '@study/contracts';
import type { StoreResources } from '@study/server';

type Input = typeof unarchiveInputSchema.Type;

import { makeArchiveMaterial } from '#server/features/materials/store/archive-material';

export function makeUnarchive(resources: StoreResources) {
  const { setArchived } = makeArchiveMaterial(resources);
  const unarchive = (input: Input) => setArchived(input.id, false);

  return { unarchive };
}
