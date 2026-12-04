/** @file Owns library within this feature. */

import type * as r from '@study/contracts';
import { atomic } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function pageLibraryOperations() {
  return {
    count: atomic((tx, v: typeof r.pageCountInputSchema.Type) => tx.store(PagesStore).count(v)),
    page: atomic((tx, v: typeof r.pageKeySchema.Type) => tx.store(PagesStore).page(v)),
    pages: atomic((tx, v: typeof r.listSchema.Type) => tx.store(PagesStore).pages(v)),
    version: atomic((tx, { id }: typeof r.versionKeySchema.Type) =>
      tx.store(PagesStore).version(id)
    ),
    versions: atomic((tx, v: typeof r.versionsSchema.Type) => tx.store(PagesStore).versions(v)),
    previewHistory: atomic((tx, v: typeof r.historySchema.Type) =>
      tx.store(PagesStore).previewHistory(v)
    ),
    previewDeletion: atomic((tx, v: typeof r.pageKeySchema.Type) =>
      tx.store(PagesStore).previewDeletion(v)
    )
  };
}
