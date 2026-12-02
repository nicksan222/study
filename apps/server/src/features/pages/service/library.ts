/** @file Owns library within this feature. */

import { storeOperation } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function pageLibraryOperations() {
  return {
    count: storeOperation(PagesStore, 'count'),
    page: storeOperation(PagesStore, 'page'),
    pages: storeOperation(PagesStore, 'pages'),
    version: storeOperation(PagesStore, 'version'),
    versions: storeOperation(PagesStore, 'versions'),
    exportVersion: storeOperation(PagesStore, 'exportVersion'),
    previewHistory: storeOperation(PagesStore, 'previewHistory'),
    previewDeletion: storeOperation(PagesStore, 'previewDeletion'),
    compare: storeOperation(PagesStore, 'comparison')
  };
}
