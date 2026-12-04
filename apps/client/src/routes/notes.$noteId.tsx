import { noteIdSchema } from '@study/contracts';
import { createFileRoute, notFound } from '@tanstack/react-router';

import { decimalId } from '../lib/navigation/route-contract';
import { sidebarOwner } from '../lib/study-client/sidebar-owner.queries';
import { Page } from '../pages/notes/page';

export const Route = createFileRoute('/notes/$noteId')({
  staticData: {
    title: 'Notes',
    section: 'notes',
    scope: 'project',
    sidebar: {
      owner: sidebarOwner(noteIdSchema, ({ noteId }) => noteId, 'note')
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
