/** @file Reads an authored page within the caller transaction. */

import type { pageKeySchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function pageInTransaction(tx: Transaction, v: typeof pageKeySchema.Type) {
  return tx.store(PagesStore).page(v);
}
