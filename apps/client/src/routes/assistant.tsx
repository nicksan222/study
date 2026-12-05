import { createFileRoute } from '@tanstack/react-router';

import { Page } from '../pages/assistant/page';

export const Route = createFileRoute('/assistant')({
  staticData: { header: 'workspace', title: 'Assistant', section: 'assistant', scope: 'global' },
  component: Page
});
