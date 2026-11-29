/** @file Finds a transform in the current transaction. */

import type * as t from '@study/contracts';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { PageTransformsStore } from '#server/features/pages/store/transforms';

export function findTransformInTransaction(tx: Transaction, v: typeof t.transformKeySchema.Type) {
  return Option.getOrNull(tx.store(PageTransformsStore).findTransform(v));
}
