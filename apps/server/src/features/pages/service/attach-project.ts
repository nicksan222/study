/** @file Adds a page to a project. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function attachProject(v: typeof r.projectLinkSchema.Type) {
  return transaction((tx) => tx.store(PagesStore).attachProject(v));
}
