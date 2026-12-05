import type { ProjectId } from '@study/server/api';
import { useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

/** Counts every retained item, independently of search and loaded sidebar pages. */
export function useSidebarCounts({
  project,
  notesReady,
  ready
}: {
  project?: ProjectId;
  notesReady: boolean;
  ready: boolean;
}) {
  const count = useQuery(orpc.notes.count.queryOptions({ input: { project }, enabled: ready }));
  const pages = useQuery(
    orpc.pages.count.queryOptions({
      input: { projectId: project, archived: false },
      enabled: ready
    })
  );
  const practice = useQuery(
    orpc.materials.count.queryOptions({
      input: { projectId: project, archived: false },
      enabled: ready
    })
  );

  return {
    notes: {
      count: ready && notesReady && count.isSuccess ? Number(count.data) : undefined
    },
    practice: {
      count:
        ready && practice.isSuccess && pages.isSuccess
          ? Number(practice.data) + Number(pages.data)
          : undefined
    }
  };
}
