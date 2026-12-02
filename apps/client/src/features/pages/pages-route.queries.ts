import { rpc } from '@study/contracts/react';

import { searchProjectId } from '#client/lib/navigation/search-project.ts';

/** Initial reads belong to the shared route transition; refetches retain the overview. */
export async function pagesRouteLoader({ deps }: { deps: { project?: string } }) {
  await rpc.pages.list.read({
    projectId: searchProjectId(deps.project),
    archived: false,
    limit: 30
  });
}
