/** @file Links an independent page to a note. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function attachInTransaction(tx: Transaction, v: typeof r.linkSchema.Type) {
  return tx.store(PagesStore).attach(v);
}

export function attach(v: typeof r.linkSchema.Type) {
  return transaction((tx) => attachInTransaction(tx, v));
}
