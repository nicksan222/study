import { libraryListOptions } from '#client/features/library/library-list.queries.ts';
import { subjectListOptions } from '#client/features/subjects/subject-list.queries.ts';
import { orpc, queryClient } from '#client/lib/api/index.ts';
import type { AppSearch } from '#client/lib/navigation/route-contract.ts';

/** Preloading is a bounded one-shot read; mounted views always reconcile independently. */
export function loadSidebar() {
  void queryClient.ensureQueryData(subjectListOptions()).catch(() => {});
  void queryClient
    .ensureQueryData(orpc.notes.list.queryOptions({ input: { limit: 100 } }))
    .catch(() => {});
}

export const practiceLoaderDeps = ({ search }: { search: AppSearch }) => ({
  project: search.project
});

export const loadPracticeSidebar = async ({ deps }: { deps: { project?: string } }) => {
  const subjects = await queryClient.ensureQueryData(subjectListOptions());
  const project = subjects.items.find((subject) => String(subject.id) === deps.project);

  if (deps.project && !project) return;

  await queryClient.ensureQueryData(libraryListOptions({ projectId: project?.id }));
};
