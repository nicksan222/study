/** @file Reads the exact transform in the current transaction. */

import type * as t from '@study/contracts';
import type { Transaction } from '@study/server';

import { PageTransformsStore } from '#server/features/pages/store/transforms';

export function transformInTransaction(tx: Transaction, v: typeof t.transformKeySchema.Type) {
  return tx.store(PageTransformsStore).transform(v);
}
