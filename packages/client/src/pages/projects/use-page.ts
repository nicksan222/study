import { useQuery } from '@tanstack/react-query';

import { subjectListOptions } from '#client/features/subjects/subject-list.queries.ts';
import { useSearchProject } from '#client/lib/navigation/search-project.ts';

export function usePage() {
  const subjects = useQuery(subjectListOptions());

  return { project: useSearchProject(), noSubjects: subjects.data?.items.length === 0 };
}
