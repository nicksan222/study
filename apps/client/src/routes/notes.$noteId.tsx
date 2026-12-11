import { noteIdSchema } from '@study/server/api';
import { createFileRoute, notFound } from '@tanstack/react-router';

import { decimalId } from '../lib/navigation/route-contract';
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
  params: {
    parse: ({ noteId }) => {
      if (!decimalId(noteId)) throw notFound();

      return { noteId: noteIdSchema.parse(BigInt(noteId)) };
    },
    stringify: ({ noteId }) => ({ noteId: String(noteId) })
  },
  component: Page
});
