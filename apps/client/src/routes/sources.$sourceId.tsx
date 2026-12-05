import { sourceIdSchema } from '@study/server/api';
import { createFileRoute } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';

import { SourcePage } from '../features/source-library';
import { routeId } from '../lib/navigation/route-contract';

export const Route = createFileRoute('/sources/$sourceId')({
  staticData: { title: 'AnswerSources', section: 'notes', scope: 'global' },
  beforeLoad: ({ params }) => {
    routeId(sourceIdSchema, params.sourceId);
  },
  loaderDeps: ({ search }) => ({
    sourceRevision: search.sourceRevision,
    sourceSnapshot: search.sourceSnapshot
  }),
  loader: ({ params }) =>
    orpc.sources.get.call({ id: routeId(sourceIdSchema, params.sourceId) }).catch(() => undefined),
  component: SourcePage
});
