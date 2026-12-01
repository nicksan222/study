/** @file Publishes a draft material version and updates its material’s current version. */

import type { publishVersionInputSchema } from '@study/contracts';
import type { StoreResources } from '@study/server';

type Input = typeof publishVersionInputSchema.Type;

import { makeReads, required } from '#server/features/materials/store/reads';
import { materialIntegrity } from '#server/features/materials/store/transactions';
import { makeWrites } from '#server/features/materials/store/writes';

export function makePublishVersion(resources: StoreResources) {
  const { readVersion } = makeReads(resources);
  const { publish } = makeWrites(resources);
  const publishVersion = (input: Input) =>
    materialIntegrity(() => {
      publish(input.id);

      return required(readVersion(input.id));
    });

  return { publishVersion };
}
