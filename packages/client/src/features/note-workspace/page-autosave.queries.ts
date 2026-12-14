import { StudyError } from '@study/server/api';
import type {
  NoteId,
  MessageId,
  VersionId,
  ChatMessage,
  PostMessageInput,
  EditMessageInput
} from '@study/server/api';
import { useEffect, useMemo, useRef } from 'react';

import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { localFamily, useLocalCell } from '#client/lib/local-state.ts';
import { repeatRequest } from '#client/lib/repeat-request.ts';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

import { pageIdentity } from './page-identity';
import type { PageTarget } from './page-identity';

type Write =
  | { kind: 'create'; input: PostMessageInput }
  | { kind: 'edit'; input: EditMessageInput };

type PageDraft = {
  text: string;
  savedText: string;
  messageId?: MessageId;
  versionId?: VersionId;
  pending: boolean;
  attempt?: Write;
  error?: unknown;
  conflict?: ChatMessage;
};

const drafts = localFamily<string, PageDraft | undefined>(() => undefined);

const pageCell = (id: NoteId, identity: string) => drafts(`${id}:${identity}`);

function initialDraft(target: PageTarget): PageDraft {
  if (target.kind === 'new') return { text: target.text ?? '', savedText: '', pending: false };

  const version = target.message.versions.find(
    (item) => item.id === target.message.activeVersionId
  );

  return {
    text: version?.text ?? '',
    savedText: version?.text ?? '',
    messageId: target.message.id,
    versionId: version?.id,
    pending: false
  };
}

async function writePage(write: Write): Promise<ChatMessage> {
  if (write.kind === 'create') return orpc.notes.postMessage.call(write.input);

  try {
    return await orpc.notes.editMessage.call(write.input);
  } catch (error) {
    // A lost edit receipt can be reconciled without creating another immutable version.
    const message = await orpc.notes.message.call({ id: write.input.messageId }).catch(() => null);
    const active = message?.versions.find((version) => version.id === message.activeVersionId);

    if (
      message &&
      active &&
      active.basedOn === write.input.expectedActiveVersionId &&
      active.text === write.input.text.trim()
    )
      return message;

    throw error;
  }
}

function prepareWrite(id: NoteId, target: PageTarget, draft: PageDraft): Write | undefined {
  if (draft.attempt) return draft.attempt;

  if (!draft.text.trim() || draft.text === draft.savedText) return undefined;

  if (draft.messageId && draft.versionId)
    return {
      kind: 'edit',
      input: {
        messageId: draft.messageId,
        text: draft.text,
        expectedActiveVersionId: draft.versionId
      }
    };

  if (target.kind === 'new')
    return {
      kind: 'create',
      input: {
        noteId: id,
        text: draft.text,
        captureKey: target.captureKey,
        requestReply: false,
        format: 'document'
      }
    };

  return undefined;
}

/** Serializes periodic writes through shared local cell ownership, retaining typing and uncertain attempts. */
export function usePageAutosave(id: NoteId, target: PageTarget) {
  const { autosaveIntervalSeconds } = useWorkspacePreferences();
  const identity = pageIdentity(target);
  const cell = pageCell(id, identity);
  const initial = useMemo(() => initialDraft(target), [target]);

  if (cell.get() === undefined) cell.set(initial);

  const stored = useLocalCell(cell);
  const draft = stored ?? initial;

  const patch = (update: (value: PageDraft) => PageDraft) =>
    cell.set(update(cell.get() ?? initial));

  const ownerRef = useRef({ identity, target });

  if (ownerRef.current.identity !== identity) ownerRef.current = { identity, target };

  const owner = ownerRef.current.target;

  useEffect(() => {
    const stop = repeatRequest(() => persistPage(id, owner), autosaveIntervalSeconds * 1000);

    return () => {
      stop();
      void persistPage(id, owner);
    };
  }, [id, owner, autosaveIntervalSeconds]);
  useEffect(() => {
    if (target.kind === 'message' && adoptsNewerVersion(cell.get(), target.message))
      cell.set(initialDraft(target));
  }, [id, identity, target, cell]);

  function acceptSavedVersion() {
    if (!draft.conflict) return;

    const incoming = initialDraft({ kind: 'message', message: draft.conflict });

    patch(() => incoming);
  }

  return {
    draft,
    identity,
    setText: (text: string) => patch((value) => ({ ...value, text })),
    save: () => persistPage(id, target, true),
    acceptSavedVersion
  };
}

/** A settled draft adopts a version saved after its own, never one a stale response predates. */
function adoptsNewerVersion(value: PageDraft | undefined, message: ChatMessage) {
  if (!value || value.pending || value.attempt || value.text !== value.savedText) return false;

  // Deletions renumber the history. Compare both IDs in the same snapshot.
  // A stale response that predates our last save cannot contain its ID.
  const { versions, activeVersionId } = message;

  if (!activeVersionId || activeVersionId === value.versionId) return false;

  const saved = versions.findIndex((version) => version.id === value.versionId);
  const active = versions.findIndex((version) => version.id === activeVersionId);

  return (!value.versionId || saved >= 0) && active > saved;
}

/** Takes write ownership before awaiting transport so remounts and timer ticks cannot replay it. */
async function persistPage(id: NoteId, target: PageTarget, manual = false) {
  const cell = pageCell(id, pageIdentity(target));
  const initial = initialDraft(target);
  const current = cell.get() ?? initial;

  if (current.pending || (!manual && current.error)) return;

  const write = prepareWrite(id, target, current);

  if (!write) return;

  const patch = (update: (value: PageDraft) => PageDraft) =>
    cell.set(update(cell.get() ?? initial));

  patch((value) => ({ ...value, pending: true, attempt: write, error: undefined }));

  try {
    const message = await writePage(write);

    patch((value) => committedPage(value, write, message));
    // Flush typing received during the write, even if its editor has since unmounted.
    await persistPage(id, target);
  } catch (error) {
    const conflict =
      current.messageId && toStudyError(error).kind === 'invalid_input'
        ? await orpc.notes.message.call({ id: current.messageId! }).catch(() => undefined)
        : undefined;

    patch((value) => ({ ...value, pending: false, error, conflict }));
  }
}

function committedPage(value: PageDraft, write: Write, message: ChatMessage): PageDraft {
  const active = message.versions.find((version) => version.id === message.activeVersionId);

  if (write.kind === 'create' && active?.id !== message.versions[0]?.id)
    return {
      ...value,
      messageId: message.id,
      pending: false,
      error: new StudyError('invalid_input', 'Page changed before capture was confirmed'),
      conflict: message
    };

  return {
    ...value,
    messageId: message.id,
    versionId: message.activeVersionId ?? undefined,
    savedText: write.input.text,
    pending: false,
    attempt: undefined,
    error: undefined,
    conflict: undefined
  };
}
