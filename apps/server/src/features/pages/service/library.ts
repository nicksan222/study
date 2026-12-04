/** @file Owns library within this feature. */

import type * as r from '@study/contracts';
import { atomic, storeOperations } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function pageLibraryOperations() {
  return {
    ...storeOperations(
      PagesStore,
      'count',
      'page',
      'pages',
      'versions',
      'previewHistory',
      'previewDeletion'
    ),
    version: atomic((tx, { id }: typeof r.versionKeySchema.Type) =>
      tx.store(PagesStore).version(id)
    )
  };
}
