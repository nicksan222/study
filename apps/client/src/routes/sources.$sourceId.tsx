import { sourceIdSchema } from '@study/contracts';
import { createFileRoute } from '@tanstack/react-router';

import { rpc } from '#client/lib/api/rpc.ts';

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
    rpc.sources.get.read({ id: routeId(sourceIdSchema, params.sourceId) }).catch(() => undefined),
  component: SourcePage
});
