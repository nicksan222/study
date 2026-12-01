/** @file Owns generation within this feature. */

import type * as e from '@study/contracts';
import { publicationAtomic } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function pageGenerationOperations() {
  return {
    createGenerated: publicationAtomic((tx, v: typeof e.createGeneratedSchema.Type) =>
      tx.store(PagesStore).createGenerated(v)
    )
  };
}
