/** @file Copies an exact source extraction into a new page. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';
import { extractionInTransaction } from '#server/features/sources/index';

import { created } from './publication.ts';

export function copySource(v: typeof r.sourceCopySchema.Type) {
  return transaction((tx) => {
    extractionInTransaction(tx, v);

    return created(tx, tx.store(PagesStore).copySource(v));
  });
}
