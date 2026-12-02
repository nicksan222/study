/** @file Owns library within this feature. */

import type * as c from '@study/contracts';
import { atomic, storeOperation } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

import { serializePageVersion } from './export-serializer.ts';

export function pageLibraryOperations() {
  return {
    count: storeOperation(PagesStore, 'count'),
    page: storeOperation(PagesStore, 'page'),
    pages: storeOperation(PagesStore, 'pages'),
    version: storeOperation(PagesStore, 'version'),
    versions: storeOperation(PagesStore, 'versions'),
    exportVersion: storeOperation(PagesStore, 'exportVersion'),
    exportFile: atomic((tx, v: typeof c.exportPageInputSchema.Type) =>
      serializePageVersion(tx.store(PagesStore).version({ id: v.id }), v.format)
    ),
    previewHistory: storeOperation(PagesStore, 'previewHistory'),
    previewDeletion: storeOperation(PagesStore, 'previewDeletion'),
    compare: storeOperation(PagesStore, 'comparison')
  };
}
