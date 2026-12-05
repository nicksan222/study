import type { ProjectId } from '@study/server/api';
import { useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

/** A subject from the shared first page of the subject list, which names and marks it. */
export function useListedSubject(id: ProjectId | undefined) {
  const subjects = useQuery(orpc.projects.list.queryOptions({ input: { limit: 100 } }));

  return id === undefined ? undefined : subjects.data?.items.find((subject) => subject.id === id);
}
