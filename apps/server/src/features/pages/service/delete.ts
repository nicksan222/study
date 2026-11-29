/** @file Deletes a page and retires its private work. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';

import { PageDeletionStore, PagesStore } from '#server/features/pages/store/index';

import { afterBodyRetirement, retireBodyWorkflows } from './retirement.ts';

export function deletePage(v: typeof r.deleteSchema.Type) {
  return transaction((tx) => {
    const preview = tx.store(PageDeletionStore).previewDeletion({ id: v.pageId });

    const executions = retireBodyWorkflows(tx, preview.versionIds);

    return { executions, result: tx.store(PagesStore).delete(v) };
  }).pipe(afterBodyRetirement);
}
