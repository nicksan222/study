import { projectIdSchema } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { useSearch } from '@tanstack/react-router';
import { Schema } from 'effect';

export function usePage() {
  const { project } = useSearch({ from: '__root__' });
  const subjects = rpc.projects.list.useQuery({ limit: 100 });

  return {
    project: project ? Schema.decodeUnknownSync(projectIdSchema)(BigInt(project)) : undefined,
    noSubjects: subjects.data?.items.length === 0
  };
}
