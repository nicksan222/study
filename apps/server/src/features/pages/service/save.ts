/** @file Saves an authored revision and records its publication. */

import type * as e from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

import { edited } from './publication.ts';

export function save(v: typeof e.saveSchema.Type) {
  return transaction((tx) => edited(tx, tx.store(PagesStore).save(v)));
}
