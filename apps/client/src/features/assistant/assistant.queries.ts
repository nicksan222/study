import type { MessageId, NoteId, ChatMessage } from '@study/contracts';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { client, orpc } from '#client/lib/api/index.ts';

/** Route preparation is a bounded one-shot read; mounted views always open live snapshots. */
export async function loadAssistant() {
  const note = await client.notes.assistantNote({});

  await client.notes.thread({ noteId: note.id, limit: 30 });
}

/** Explicit cursor navigation replaces the visible page rather than accumulating stale membership. */
export function useAssistantChats() {
  const [before, setBefore] = useState<NoteId>();
  const query = useQuery(orpc.notes.assistantChats.queryOptions({ input: { limit: 30, before } }));

  return {
    ...query,
    fetchNextPage: () => {
      if (query.data?.next) setBefore(query.data.next);
    }
  };
}

export function useAssistantThread(noteId?: NoteId) {
  const [page, setPage] = useState<{ noteId: NoteId; before: MessageId }>();
  const before = page && page.noteId === noteId ? page.before : undefined;
  const query = useQuery(
    orpc.notes.thread.queryOptions({
      input: noteId === undefined ? skipToken : { noteId, before, limit: 30 }
    })
  );

  return {
    ...query,
    fetchNextPage: () => {
      if (noteId !== undefined && query.data?.next) setPage({ noteId, before: query.data.next });
    }
  };
}

export function useAssistantReply(message?: ChatMessage) {
  return useQuery(
    orpc.notes.replyVersion.queryOptions({
      input: message?.activeVersionId
        ? {
            noteId: message.noteId,
            messageId: message.id,
            versionId: message.activeVersionId
          }
        : skipToken
    })
  );
}
