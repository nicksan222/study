import { createFileRoute, redirect } from '@tanstack/react-router';

import { noteParams } from '../lib/navigation/route-contract';

/** The address note text stores for another note, for a link opened outside the app's window. */
export const Route = createFileRoute('/note/$noteId')({
  params: noteParams,
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/notes/$noteId', params, replace: true });
  }
});
