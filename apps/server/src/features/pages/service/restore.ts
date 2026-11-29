/** @file Restores an authored revision and records its publication. */

import type * as e from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

import { edited } from './publication.ts';

export function restore(v: typeof e.restoreSchema.Type) {
  return transaction((tx) => edited(tx, tx.store(PagesStore).restore(v)));
}
