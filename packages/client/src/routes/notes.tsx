import { createFileRoute, Outlet } from '@tanstack/react-router';

import { loadNoteAppearance } from '../features/note-workspace';

export const Route = createFileRoute('/notes')({
  staticData: { title: 'Notes', section: 'notes', scope: 'project' },
  loader: loadNoteAppearance,
  component: Outlet
});
