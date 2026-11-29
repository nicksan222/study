import { createFileRoute } from '@tanstack/react-router';

import { Page } from '../pages/projects/page';

export const Route = createFileRoute('/projects')({
  staticData: { title: 'Projects', section: 'notes', scope: 'project' },
  component: Page
});
