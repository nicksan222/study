import { pageIdSchema, pageVersionIdSchema } from '@study/contracts';
import { createFileRoute } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';

import { PageReaderPage } from '../features/pages';
import { routeId } from '../lib/navigation/route-contract';
import { sidebarOwner } from '../lib/study-client/sidebar-owner.queries';

export const Route = createFileRoute('/practice/study-notes/$pageId')({
  staticData: {
    title: 'SourcePage',
    section: 'practice',
    scope: 'project',
    sidebar: {
      owner: sidebarOwner(pageIdSchema, ({ pageId }) => pageId, 'page')
    }
  },
  beforeLoad: ({ params }) => {
    routeId(pageIdSchema, params.pageId);
  },
  loaderDeps: ({ search }) => ({ pageVersion: search.pageVersion }),
  loader: ({ params, deps }) =>
    Promise.all([
      orpc.pages.get.call({ id: routeId(pageIdSchema, params.pageId) }).catch(() => undefined),
      deps.pageVersion
        ? orpc.pages.version
            .call({ id: routeId(pageVersionIdSchema, deps.pageVersion) })
            .catch(() => undefined)
        : undefined
    ]),
  component: PageReaderPage
});
