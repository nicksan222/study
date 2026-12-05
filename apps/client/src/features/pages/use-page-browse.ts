import type { PageId, ProjectId } from '@study/server/api';
import { useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useCursorRecovery, useCursorWindow } from '#client/lib/cursor-window.tsx';

/** Published-page browsers share navigation, owner filters and unavailable-anchor recovery. */
export function usePageBrowse(projectId?: ProjectId, archived = false) {
  const navigation = useCursorWindow<PageId>(`${projectId}:${archived}`);
  const query = useQuery(
    orpc.pages.list.queryOptions({
      input: { projectId, archived, limit: navigation.limit, cursor: navigation.cursor }
    })
  );

  useCursorRecovery(navigation, query.error);

  return { query, navigation };
}
