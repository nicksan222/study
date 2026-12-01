/** @file Loads a material version with its persisted content and links. */

import type { materialVersionInputSchema } from '@study/contracts';
import type { StoreResources } from '@study/server';

type Input = typeof materialVersionInputSchema.Type;

import { makeReads } from '#server/features/materials/store/reads';

export function makeGetVersion(resources: StoreResources) {
  const { readVersion } = makeReads(resources);
  const getVersion = (input: Input) => readVersion(input.id);

  return { getVersion };
}
