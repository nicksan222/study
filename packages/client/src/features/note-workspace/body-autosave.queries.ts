import { StudyError } from '@study/server/api';
import type { NoteId, VersionId } from '@study/server/api';
import type { RichNoteSnapshot } from '@study/ui';
import { useEffect, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { localFamily, useLocalCell } from '#client/lib/local-state.ts';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

import { deletionAttempt } from './deletion.queries';

type SavedBody = { text: string; versionId: VersionId | null };

type BodyDraft = {
  saved: SavedBody;
  text: string;
  pending?: boolean;
  error?: unknown;
  conflict?: SavedBody;
  recoveryBase?: string;
};

const drafts = localFamily<NoteId, BodyDraft | undefined>(() => undefined);

export const starterTransfer = localFamily<
  NoteId,
  { text: string; submitted: string; snapshot?: RichNoteSnapshot } | undefined
>(() => undefined);

function storageKey(id: NoteId) {
  return `study:note-body:${id}`;
}

function readDraft(id: NoteId): { text: string; base: string } | undefined {
  try {
    const raw = window.sessionStorage.getItem(storageKey(id));

    if (!raw) return undefined;

    const value: unknown = JSON.parse(raw);

    if (
      typeof value === 'object' &&
      value !== null &&
      'text' in value &&
      typeof value.text === 'string' &&
      'base' in value &&
      typeof value.base === 'string'
    )
      return { text: value.text, base: value.base };
  } catch {
    // In-memory drafts still work when browser storage is unavailable.
  }
}

function rememberDraft(id: NoteId, draft: BodyDraft) {
  try {
    if (draft.text === draft.saved.text) window.sessionStorage.removeItem(storageKey(id));
    else
      window.sessionStorage.setItem(
        storageKey(id),
        JSON.stringify({
          text: draft.text,
          base: draft.recoveryBase ?? String(draft.saved.versionId)
        })
      );
  } catch {
    // In-memory drafts still work when browser storage is unavailable.
  }
}

function updateBody(id: NoteId, draft: BodyDraft) {
  drafts(id).set(draft);
  rememberDraft(id, draft);
}

function initialDraft(id: NoteId, saved: SavedBody): BodyDraft {
  const transfer = starterTransfer(id).get();

  if (transfer)
    return { saved, text: transfer.text === transfer.submitted ? saved.text : transfer.text };

  const stored = readDraft(id);

  if (!stored || stored.text === saved.text) return { saved, text: saved.text };

  if (stored.base === String(saved.versionId)) return { saved, text: stored.text };

  return {
    saved,
    text: stored.text,
    error: new StudyError('invalid_input', 'Notebook changed while a local draft was present'),
    conflict: saved,
    recoveryBase: stored.base
  };
}

function syncBody(id: NoteId, saved: SavedBody, initial: BodyDraft) {
  const current = drafts(id).get();

  if (!current) {
    updateBody(id, initial);
  } else if (
    !current.pending &&
    !current.error &&
    current.text === current.saved.text &&
    saved.versionId !== null &&
    (current.saved.versionId === null || saved.versionId > current.saved.versionId)
  ) {
    updateBody(id, { saved, text: saved.text });
  }
}

function pendingBodyWrite(id: NoteId, retry: boolean) {
  const draft = drafts(id).get();

  if (deletionAttempt(id).get().started || !draft || draft.pending || draft.conflict)
    return undefined;

  return (retry || !draft.error) && draft.text !== draft.saved.text ? draft : undefined;
}

async function writeBody(id: NoteId, text: string, versionId: VersionId | null) {
  try {
    return {
      saved: await orpc.notes.saveBody.call({ noteId: id, text, expectedVersionId: versionId })
    };
  } catch (error) {
    const current = await readBodyAfterFailure(id);

    if (current?.versionId === versionId || !current) return { error };

    if (current.text === text) return { saved: current };

    return { error, conflict: current };
  }
}

async function readBodyAfterFailure(id: NoteId) {
  try {
    return await orpc.notes.body.call({ noteId: id });
  } catch {
    // A detached transport or failed receipt read leaves the draft available for retry.
    return undefined;
  }
}

async function persistBody(id: NoteId, retry = false) {
  const draft = pendingBodyWrite(id, retry);

  if (!draft) return;

  const patch = (fields: Partial<BodyDraft>) =>
    updateBody(id, { ...(drafts(id).get() ?? draft), ...fields });

  patch({ pending: true, error: undefined });

  const result = await writeBody(id, draft.text, draft.saved.versionId);

  if (result.saved) {
    patch({ saved: result.saved, pending: false });
    await persistBody(id);
  } else {
    patch({ error: result.error, conflict: result.conflict, pending: false });
  }
}

/** Keeps one in-flight write per note, even while navigating between notebooks. */
export function useBodyAutosave(id: NoteId, saved: SavedBody) {
  const { autosaveIntervalSeconds } = useWorkspacePreferences();
  const cell = drafts(id);
  const [initial] = useState(() => initialDraft(id, saved));
  const stored = useLocalCell(cell);
  const draft = stored ?? initial;
  const [resume] = useState(() => {
    const transfer = starterTransfer(id).get();

    // The snapshot is of the transferred text, so newer text opens from its Markdown instead.
    return transfer?.text === draft.text ? transfer.snapshot : undefined;
  });

  useEffect(() => {
    syncBody(id, saved, initial);
    starterTransfer(id).set(undefined);
  }, [id, saved, initial]);
  useEffect(() => {
    if (draft.text === draft.saved.text || draft.error) return;

    const timer = window.setTimeout(() => void persistBody(id), autosaveIntervalSeconds * 1000);

    return () => window.clearTimeout(timer);
  }, [id, autosaveIntervalSeconds, draft.text, draft.saved.text, draft.error]);
  useEffect(() => {
    const flush = () => void persistBody(id);

    window.addEventListener('pagehide', flush);

    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [id]);

  return {
    draft,
    resume,
    setText: (text: string) => updateBody(id, { ...(cell.get() ?? draft), text }),
    retry: () => void persistBody(id, true),
    acceptSaved: () => {
      if (draft.conflict) updateBody(id, { saved: draft.conflict, text: draft.conflict.text });
    }
  };
}
