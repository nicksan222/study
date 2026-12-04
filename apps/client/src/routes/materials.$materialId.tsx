import { createFileRoute } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';

import { ReaderPage, MaterialRouteError, materialId } from '../features/material-library';

export const Route = createFileRoute('/materials/$materialId')({
  staticData: { title: 'Practice', section: 'practice', scope: 'global' },
  beforeLoad: ({ params }) => {
    materialId(params.materialId);
  },
  loaderDeps: ({ search }) => ({ project: search.project }),
  loader: ({ params }) =>
    orpc.materials.get.call({ id: materialId(params.materialId) }).catch(() => undefined),
  errorComponent: MaterialRouteError,
  component: ReaderPage
});
