import { orpc } from '#client/lib/api/index.ts';
import { searchProjectId } from '#client/lib/navigation/search-project.ts';

/** Initial reads belong to the shared route transition; refetches retain the overview. */
export async function pagesRouteLoader({ deps }: { deps: { project?: string } }) {
  await orpc.pages.list.call({
    projectId: searchProjectId(deps.project),
    archived: false,
    limit: 30
  });
}
