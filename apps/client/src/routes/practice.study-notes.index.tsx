import { createFileRoute } from '@tanstack/react-router';

import { practiceLoaderDeps, loadPracticeSidebar } from '../app/shell/sidebar-loaders';
import { pagesRouteLoader } from '../features/pages';
import { Page } from '../pages/study-notes/page';

export const Route = createFileRoute('/practice/study-notes/')({
  staticData: { title: 'Practice', section: 'practice', scope: 'project' },
  loaderDeps: practiceLoaderDeps,
  loader: (context) => Promise.all([loadPracticeSidebar(context), pagesRouteLoader(context)]),
  component: Page
});
