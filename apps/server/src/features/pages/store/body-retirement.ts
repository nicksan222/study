/** @file Finds generation requests whose exact Page bodies are being retired. */

import type { PageVersionId } from '@study/contracts';
import { sql } from '@study/db';
import type { StoreResources } from '@study/server';

/** Body retirement row access over one transaction; raw note ownership is not transferred. */
export function makeBodyRetirementRows({ db }: StoreResources) {
  return {
    /** Transform and generation requests that published one of these versions. */
    generationRequestIds(ids: readonly PageVersionId[]) {
      if (!ids.length) return [];

      return db.orm
        .all<{ id: string }>(sql`
          SELECT id FROM page_transform_requests WHERE result_version_id IN ${ids}
          UNION SELECT id FROM page_generation_requests WHERE result_version_id IN ${ids}
        `)
        .map((row) => row.id);
    }
  };
}
