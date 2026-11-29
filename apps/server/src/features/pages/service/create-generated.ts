/** @file Publishes a generated page under its native ownership guard. */

import type * as e from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function createGenerated(v: typeof e.createGeneratedSchema.Type) {
  return publicationTransaction((tx) => tx.store(PagesStore).createGenerated(v));
}
