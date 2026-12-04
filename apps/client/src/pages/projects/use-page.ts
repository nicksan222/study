import { useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useSearchProject } from '#client/lib/navigation/search-project.ts';

export function usePage() {
  const subjects = useQuery(orpc.projects.list.queryOptions({ input: { limit: 100 } }));

  return { project: useSearchProject(), noSubjects: subjects.data?.items.length === 0 };
}
