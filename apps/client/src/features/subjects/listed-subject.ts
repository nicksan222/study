import type { ProjectId } from '@study/contracts';
import { rpc } from '@study/contracts/react';

/** A subject from the shared first page of the subject list, which names and marks it. */
export function useListedSubject(id: ProjectId | undefined) {
  const subjects = rpc.projects.list.useQuery({ limit: 100 });

  return id === undefined ? undefined : subjects.data?.items.find((subject) => subject.id === id);
}
