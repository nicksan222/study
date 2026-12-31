import { createFileRoute } from '@tanstack/react-router';

import { Page } from '../pages/shorts/page';

export const Route = createFileRoute('/shorts/')({
  staticData: { header: 'workspace', title: 'Shorts', section: 'shorts', scope: 'project' },
  component: Page
});
