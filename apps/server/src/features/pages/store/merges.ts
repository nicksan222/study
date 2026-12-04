/** @file Reads pending page merges and recent completed publication history. */

import type { ProjectId } from '@study/contracts';
import { and, desc, eq, isNull, sql } from '@study/db';
import { page_transform_requests as requests } from '@study/db';
import type { StoreResources } from '@study/server';

import { decodeTransformRequest } from './transforms.ts';

/** One page of standalone merges or study notes, pending or completed. */
export type MergePageInput = {
  projectId?: ProjectId;
  studyNotes?: boolean;
  pending: boolean;
  offset: number;
  limit: number;
};

/** Merge row access over one transaction; pending merges stay reachable apart from history. */
export function makeMergeRows({ db }: StoreResources) {
  return {
    merges({ projectId, studyNotes, pending, offset, limit }: MergePageInput) {
      const requestKey = studyNotes ? '$.studyNotes' : '$.merge';
      const scope = and(
        isNull(requests.note_id),
        eq(requests.cancelled, false),
        sql`json_type(${requests.request}, ${requestKey}) = 'object'`,
        projectId === undefined
          ? undefined
          : sql`json_extract(${requests.request}, ${requestKey + '.projectId'}) = ${String(projectId)}`
      );

      return db.orm
        .select()
        .from(requests)
        .where(
          and(
            scope,
            pending
              ? isNull(requests.result_version_id)
              : sql`${requests.result_version_id} IS NOT NULL`
          )
        )
        .orderBy(desc(requests.created_at), desc(requests.id))
        .offset(offset)
        .limit(limit)
        .all()
        .map(decodeTransformRequest);
    }
  };
}
