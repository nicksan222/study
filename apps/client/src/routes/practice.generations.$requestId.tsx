import { createFileRoute } from '@tanstack/react-router';

import { loadPracticeSidebar, practiceLoaderDeps } from '../app/shell/sidebar-loaders';
import { PracticeGenerationPage } from '../features/practice';

export const Route = createFileRoute('/practice/generations/$requestId')({
  staticData: { header: 'workspace', title: 'Practice', section: 'practice', scope: 'project' },
  loaderDeps: practiceLoaderDeps,
  loader: loadPracticeSidebar,
  component: PracticeGenerationPage
});
