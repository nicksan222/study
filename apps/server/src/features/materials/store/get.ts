/** @file Loads a material detail record through the typed store query path. */

import type { materialInputSchema } from '@study/contracts';
import type { StoreResources } from '@study/server';

type Input = typeof materialInputSchema.Type;

import { makeReads } from '#server/features/materials/store/reads';

export function makeGet(resources: StoreResources) {
  const { readMaterial } = makeReads(resources);
  const get = (input: Input) => readMaterial(input.id);

  return { get };
}
