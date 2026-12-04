import { rpc } from '#client/lib/api/rpc.ts';
import { useSearchProject } from '#client/lib/navigation/search-project.ts';

export function usePage() {
  const subjects = rpc.projects.list.useQuery({ limit: 100 });

  return { project: useSearchProject(), noSubjects: subjects.data?.items.length === 0 };
}
