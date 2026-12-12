import type { MessageId, NoteCursor, NoteId, ProjectId } from '@study/server/api';
import { useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useCursorRecovery, useCursorWindow } from '#client/lib/cursor-window.tsx';

type Window<Cursor> = ReturnType<typeof useCursorWindow<Cursor>>;

function withWindowNavigation<
  Cursor,
  Query extends { data?: { readonly next: Cursor | null }; isFetching: boolean }
>(state: Query, pagination: Window<Cursor>) {
  return {
    ...state,
    pagination,
    hasNextPage: state.data?.next != null,
    isFetchingNextPage: state.isFetching,
    fetchNextPage: () => pagination.more(state.data?.next)
  };
}

/** Each bounded live window refreshes its complete membership and ordering. */
export function useThreadPage(noteId: NoteId) {
  const pagination = useCursorWindow<MessageId>(String(noteId));
  const state = useQuery(
    orpc.notes.thread.queryOptions({
      input: {
        noteId,
        before: pagination.cursor,
        limit: pagination.limit
      }
    })
  );

  return withWindowNavigation(state, pagination);
}

function useNoteListWindow(project?: ProjectId | null) {
  const pagination = useCursorWindow<NoteCursor>(
    project === undefined ? 'all' : project === null ? 'unassigned' : String(project)
  );
  const state = useQuery(
    orpc.notes.list.queryOptions({
      input: {
        project,
        before: pagination.cursor,
        limit: pagination.limit
      }
    })
  );

  return { state, pagination };
}

export function useNoteList(project?: ProjectId | null) {
  const { state, pagination } = useNoteListWindow(project);

  return withWindowNavigation(state, pagination);
}

export function useRecoveringNoteList(project?: ProjectId | null) {
  const { state, pagination } = useNoteListWindow(project);

  useCursorRecovery(pagination, state.error);

  return { state, pagination };
}
