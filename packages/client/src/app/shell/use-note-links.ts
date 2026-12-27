import { noteIdSchema } from '@study/server/api';
import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';

import { decimalId, routeId } from '#client/lib/navigation/route-contract.ts';

/** The note a click asks for, unless the browser should handle it. */
function linkedNote(event: MouseEvent) {
  // The browser opens these elsewhere, where the `/note/$noteId` route takes over.
  const modifiers = [event.metaKey, event.ctrlKey, event.shiftKey, event.altKey];

  if (modifiers.includes(true)) return undefined;

  // Selecting the text of a link also ends in a click.
  if (window.getSelection()?.isCollapsed === false) return undefined;

  const link = event.target instanceof Element ? event.target.closest('a') : null;
  const id = /^\/note\/(\d+)(?:#|$)/.exec(link?.getAttribute('href') ?? '')?.[1];

  return decimalId(id) ? routeId(noteIdSchema, id) : undefined;
}

/**
 * Note text stores a link to another note as `/note/<id>`, whatever address the app is served at.
 * Following it stays in the window, also from an editor, where the browser ignores links.
 */
export function useNoteLinks() {
  const navigate = useNavigate();

  useEffect(() => {
    const follow = (event: MouseEvent) => {
      const noteId = linkedNote(event);

      if (!noteId) return;

      event.preventDefault();
      void navigate({ to: '/notes/$noteId', params: { noteId } });
    };

    document.addEventListener('click', follow);

    return () => document.removeEventListener('click', follow);
  }, [navigate]);
}
