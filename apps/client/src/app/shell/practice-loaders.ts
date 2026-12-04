import { materialIdSchema } from '@study/contracts';

import { MaterialRouteError, materialId } from '#client/features/material-library/index.ts';
import { orpc, queryClient } from '#client/lib/api/index.ts';
import type { AppSearch, PageMetadata } from '#client/lib/navigation/route-contract.ts';
import { sidebarOwner } from '#client/lib/study-client/sidebar-owner.queries.ts';

type Params = { params: { materialId: string } };

/** Route options shared by the practice and flashcard views of one material. */
export const materialRoute = (title: PageMetadata['title']) => ({
  staticData: {
    header: 'workspace' as const,
    title,
    section: 'practice' as const,
    scope: 'project' as const,
    sidebar: { owner: sidebarOwner(materialIdSchema, (params) => params.materialId, 'material') }
  },
  beforeLoad: ({ params }: Params) => {
    materialId(params.materialId);
  },
  loaderDeps: ({ search }: { search: AppSearch }) => ({
    version: search.version,
    attempt: search.attempt
  }),
  loader: ({ params }: Params) =>
    queryClient
      .ensureQueryData(
        orpc.materials.get.queryOptions({ input: { id: materialId(params.materialId) } })
      )
      .catch(() => undefined),
  errorComponent: MaterialRouteError
});
