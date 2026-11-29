/** @file Updates authored page metadata with revision checks. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function updateMetadata(v: typeof r.metadataSchema.Type) {
  return transaction((tx) => tx.store(PagesStore).updateMetadata(v));
}
