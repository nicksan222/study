/** @file Removes a page from a project. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function detachProject(v: typeof r.projectLinkSchema.Type) {
  return transaction((tx) => tx.store(PagesStore).detachProject(v));
}
