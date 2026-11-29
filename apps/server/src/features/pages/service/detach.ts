/** @file Unlinks an independent page from a note. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function detach(v: typeof r.linkSchema.Type) {
  return transaction((tx) => tx.store(PagesStore).detach(v));
}
