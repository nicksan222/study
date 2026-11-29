/** @file Retires exact page history before releasing private work. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';

import { PageHistoryStore, PagesStore } from '#server/features/pages/store/index';

import { afterBodyRetirement, retireBodyWorkflows } from './retirement.ts';

export function retireHistory(v: typeof r.retireSchema.Type) {
  return transaction((tx) => {
    const preview = tx.store(PageHistoryStore).previewHistory(v);

    const executions = retireBodyWorkflows(tx, preview.versionIds);

    return { executions, result: tx.store(PagesStore).retireHistory(v) };
  }).pipe(afterBodyRetirement);
}
