/** @file Reads exact authored pages and versions and compares their revisions. */

import type { pageKeySchema, versionKeySchema } from '@study/contracts';
import { useStore } from '@study/server';
import type { Transaction } from '@study/server';

import {
  PageComparisonsStore,
  PageVersionsStore,
  PagesStore
} from '#server/features/pages/store/index';

export function pageInTransaction(tx: Transaction, v: typeof pageKeySchema.Type) {
  return tx.store(PagesStore).page(v);
}

export function versionInTransaction(tx: Transaction, id: (typeof versionKeySchema.Type)['id']) {
  return tx.store(PageVersionsStore).version({ id });
}

export function* pageReaderOperations() {
  const { page } = yield* useStore(PagesStore);
  const { version } = yield* useStore(PageVersionsStore);
  const { comparison } = yield* useStore(PageComparisonsStore);

  return { page, version, compare: comparison };
}
