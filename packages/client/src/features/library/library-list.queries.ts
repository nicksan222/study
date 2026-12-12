import type { MaterialId, ProjectId } from '@study/server/api';
import { skipToken } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

/** Practice preloads the same active material page that the sidebar reads. */
export function libraryListOptions(
  page: { projectId?: ProjectId; cursor?: MaterialId } | typeof skipToken
) {
  return orpc.materials.list.queryOptions({
    input: page === skipToken ? skipToken : { ...page, archived: false, limit: 100 }
  });
}
