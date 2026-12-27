import { createFileRoute } from '@tanstack/react-router';

import { noteParams } from '../lib/navigation/route-contract';
import { sidebarOwner } from '../lib/sidebar-owner.queries';
import { Page } from '../pages/notes/page';

export const Route = createFileRoute('/notes/$noteId')({
  staticData: {
    title: 'Notes',
    section: 'notes',
    scope: 'project',
    sidebar: {
      owner: sidebarOwner('note', ({ noteId }) => noteId)
    }
  },
  params: noteParams,
  component: Page
});
