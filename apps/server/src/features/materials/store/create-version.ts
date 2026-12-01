/** @file Creates a new material version with its validated input and parent links. */

import type { createVersionInputSchema } from '@study/contracts';
import type { StoreResources } from '@study/server';

type Input = typeof createVersionInputSchema.Type;

import { makeReads, required } from '#server/features/materials/store/reads';
import { materialIntegrity } from '#server/features/materials/store/transactions';
import { makeWrites } from '#server/features/materials/store/writes';

export function makeCreateVersion(resources: StoreResources) {
  const { readVersion } = makeReads(resources);
  const { insertVersion } = makeWrites(resources);
  const createVersion = (input: Input) =>
    materialIntegrity(() => required(readVersion(insertVersion(input.materialId, input))));

  return {
    createVersion
  };
}
