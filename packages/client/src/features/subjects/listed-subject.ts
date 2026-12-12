import type { ProjectId } from '@study/server/api';
import { useQuery } from '@tanstack/react-query';

import { subjectListOptions } from './subject-list.queries';

/** A subject from the shared first page of the subject list, which names and marks it. */
export function useListedSubject(id: ProjectId | undefined) {
  const subjects = useQuery(subjectListOptions());

  return id === undefined ? undefined : subjects.data?.items.find((subject) => subject.id === id);
}
