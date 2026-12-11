import type { ProjectId } from '@study/server/api';

import { orpc } from '#client/lib/api/index.ts';

/** Route preloads and mounted subject lists share the same first-page query. */
export function subjectListOptions(before?: ProjectId) {
  return orpc.projects.list.queryOptions({
    input: before === undefined ? { limit: 100 } : { limit: 100, before }
  });
}
