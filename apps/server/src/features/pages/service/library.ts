/** @file Owns library within this feature. */

import type * as c from '@study/contracts';
import { atomic } from '@study/server';

import {
  PageComparisonsStore,
  PageDeletionStore,
  PageExportsStore,
  PageHistoryStore,
  PageVersionsStore,
  PagesStore
} from '#server/features/pages/store/index';

import { serializePageVersion } from './export-serializer.ts';

export function pageLibraryOperations() {
  return {
    count: atomic((tx, v: typeof c.pageCountInputSchema.Type) => tx.store(PagesStore).count(v)),
    page: atomic((tx, v: typeof c.pageKeySchema.Type) => tx.store(PagesStore).page(v)),
    pages: atomic((tx, v: typeof c.listSchema.Type) => tx.store(PagesStore).pages(v)),
    version: atomic((tx, v: typeof c.versionKeySchema.Type) =>
      tx.store(PageVersionsStore).version(v)
    ),
    versions: atomic((tx, v: typeof c.versionsSchema.Type) =>
      tx.store(PageVersionsStore).versions(v)
    ),
    exportVersion: atomic((tx, v: typeof c.versionKeySchema.Type) =>
      tx.store(PageExportsStore).exportVersion(v)
    ),
    exportFile: atomic((tx, v: typeof c.exportPageInputSchema.Type) =>
      serializePageVersion(tx.store(PageVersionsStore).version({ id: v.id }), v.format)
    ),
    previewHistory: atomic((tx, v: typeof c.historySchema.Type) =>
      tx.store(PageHistoryStore).previewHistory(v)
    ),
    previewDeletion: atomic((tx, v: typeof c.pageKeySchema.Type) =>
      tx.store(PageDeletionStore).previewDeletion(v)
    ),
    compare: atomic((tx, v: typeof c.compareSchema.Type) =>
      tx.store(PageComparisonsStore).comparison(v)
    )
  };
}
