/** @file Creates an authored page and records its publication. */

import type * as e from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

import { created } from './publication.ts';

export function createInTransaction(tx: Transaction, v: typeof e.createSchema.Type) {
  return created(tx, tx.store(PagesStore).create(v));
}

export function create(v: typeof e.createSchema.Type) {
  return transaction((tx) => createInTransaction(tx, v));
}
