/** @file Lists pending merges and recent completed requests. */

import type * as t from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import type { useStore } from '@study/server';
import { Effect } from 'effect';

import type { PageMergesStore } from '#server/features/pages/store/merges';

type ReadMerges = Effect.Success<ReturnType<typeof useStore<typeof PageMergesStore>>>['merges'];

export const listMerges = Effect.fnUntraced(function* (
  readMerges: ReadMerges,
  v: { projectId?: ProjectId; studyNotes?: boolean }
) {
  const pending: (typeof t.transformSnapshotSchema.Type)[] = [];
  let page;

  do {
    page = yield* readMerges({
      ...v,
      pending: true,
      offset: pending.length,
      limit: 1000
    });
    pending.push(...page);
  } while (page.length === 1000);

  const completed = yield* readMerges({ ...v, pending: false, offset: 0, limit: 3 });

  return [...pending, ...completed];
});
