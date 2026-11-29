/** @file Archives or restores a page in the library. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function archive(v: typeof r.archiveSchema.Type) {
  return transaction((tx) => tx.store(PagesStore).archive(v));
}
