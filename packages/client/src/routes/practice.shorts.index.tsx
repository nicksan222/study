import { createFileRoute } from '@tanstack/react-router';

import { practiceLoaderDeps, loadPracticeSidebar } from '../app/shell/sidebar-loaders';
import { Page } from '../pages/shorts/page';

export const Route = createFileRoute('/practice/shorts/')({
  staticData: { header: 'workspace', title: 'Shorts', section: 'practice', scope: 'project' },
  loaderDeps: practiceLoaderDeps,
  loader: loadPracticeSidebar,
  component: Page
});
