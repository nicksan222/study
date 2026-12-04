import { StudyError } from '@study/contracts';
import type {
  Document,
  PageId,
  PageVersionId,
  NoteId,
  SavePageInput,
  Page
} from '@study/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useCursorRecovery, useCursorWindow } from '#client/lib/cursor-window.tsx';
import { repeatRequest } from '#client/lib/study-client/repeat-request.ts';
import { useWorkspacePreferences } from '#client/lib/study-client/workspace-preferences.queries.ts';

import { equalDocument } from './equal-document';
import { localFamily, useLocalCell } from './local-state';

type SaveInput = SavePageInput;

export function useLinkedPages(noteId: NoteId) {
  const pagination = useCursorWindow<PageId>(String(noteId));
  const query = useQuery(
    orpc.pages.list.queryOptions({
      input: {
        noteId,
        cursor: pagination.cursor,
        limit: pagination.limit,
        archived: false
      }
    })
  );

  useCursorRecovery(pagination, query.error);

  return { ...query, pagination };
}

type Draft = {
  document: Document;
  saved: Document;
  versionId: PageVersionId;
  pending: boolean;
  attempt?: SaveInput;
  error?: unknown;
  conflict?: Page;
};

const drafts = localFamily<PageId, Draft | undefined>(() => undefined);

function initialDraft(page: Page): Draft {
  if (!page.version)
    throw new StudyError('invalid_input', 'Only authored pages can be edited directly');

  return {
    document: page.version.document,
    saved: page.version.document,
    versionId: page.version.id,
    pending: false
  };
}

/** Pages owns versioned content; local cells hold unsaved edits and retry receipts. */
export function useNotePageAutosave(page: Page) {
  const { autosaveIntervalSeconds } = useWorkspacePreferences();
  const initial = useMemo(() => initialDraft(page), [page]);
  const cell = drafts(page.id);

  if (cell.get() === undefined) cell.set(initial);
  const stored = useLocalCell(cell);
  const draft = stored ?? initial;

  const id = page.id;

  useEffect(() => {
    const stop = repeatRequest(() => persistPage(id), autosaveIntervalSeconds * 1000);

    return () => {
      stop();
      void persistPage(id);
    };
  }, [id, autosaveIntervalSeconds]);
  useEffect(() => {
    cell.set(
      ((current) =>
        current &&
        !current.pending &&
        !current.attempt &&
        equalDocument(current.document, current.saved) &&
        page.version !== null &&
        page.version.id > current.versionId
          ? initialDraft(page)
          : current)(cell.get())
    );
  }, [cell, page]);

  return {
    document: draft.document,
    pending: draft.pending,
    dirty: !equalDocument(draft.document, draft.saved),
    error: draft.error,
    conflict: draft.conflict,
    change: (document: Document) => cell.set({ ...(cell.get() ?? initial), document }),
    save: () => persistPage(id, true),
    acceptSavedVersion: () => {
      if (draft.conflict) cell.set(initialDraft(draft.conflict));
    }
  };
}

function saveBlocked(draft: Draft, manual: boolean) {
  return draft.pending || (!manual && draft.error !== undefined) || draft.conflict !== undefined;
}

async function persistPage(id: PageId, manual = false): Promise<void> {
  const cell = drafts(id);
  const draft = cell.get();

  if (!draft || saveBlocked(draft, manual)) return;

  if (!draft.attempt && equalDocument(draft.document, draft.saved)) return;

  const input = draft.attempt ?? {
    pageId: id,
    expectedVersionId: draft.versionId,
    key: crypto.randomUUID(),
    document: draft.document
  };
  const patch = (update: (current: Draft) => Draft) => cell.set(update(cell.get() ?? draft));

  patch((current) => ({ ...current, pending: true, attempt: input, error: undefined }));

  try {
    const outcome = await orpc.pages.save.call(input);

    if (outcome.outcome === 'conflict') {
      const conflict = await orpc.pages.get.call({ id });

      patch((current) => ({
        ...current,
        pending: false,
        conflict,
        error: new StudyError('invalid_input', 'Document changed before save')
      }));

      return;
    }

    patch((current) => ({
      ...current,
      saved: input.document,
      versionId: outcome.submittedVersionId,
      pending: false,
      attempt: undefined,
      error: undefined
    }));
    await persistPage(id);
  } catch (error) {
    patch((current) => ({ ...current, pending: false, error }));
  }
}
