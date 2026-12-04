import { orpc, queryClient } from '#client/lib/api/index.ts';
import type { AppSearch } from '#client/lib/navigation/route-contract.ts';

/** Preloading is a bounded one-shot read; mounted views always reconcile independently. */
export function loadSidebar() {
  void queryClient
    .ensureQueryData(orpc.projects.list.queryOptions({ input: { limit: 100 } }))
    .catch(() => {});
  void queryClient
    .ensureQueryData(orpc.notes.list.queryOptions({ input: { limit: 100 } }))
    .catch(() => {});
}

export const practiceLoaderDeps = ({ search }: { search: AppSearch }) => ({
  project: search.project
});

export const loadPracticeSidebar = async ({ deps }: { deps: { project?: string } }) => {
  const subjects = await queryClient.ensureQueryData(
    orpc.projects.list.queryOptions({ input: { limit: 100 } })
  );
  const project = subjects.items.find((subject) => String(subject.id) === deps.project);

  if (deps.project && !project) return;

  await queryClient.ensureQueryData(
    orpc.materials.list.queryOptions({
      input: { projectId: project?.id, archived: false, limit: 100 }
    })
  );
};
