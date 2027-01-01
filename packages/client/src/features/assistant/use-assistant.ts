import { StudyError } from '@study/server/api';
import type { NoteId, ChatMessage, ErrorKind, Note, Execution } from '@study/server/api';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import { needsAiSettings, providerRefusal } from '#client/lib/ai-failure.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import type { AiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';

import { useAssistantReply, useAssistantThread } from './assistant.queries';
import { useAssistantDraft, useAssistantSelection } from './note';

/** Reads committed history and keeps idempotent sends recoverable after transport failures. */
export function useAssistant(scope?: NoteId) {
  const readiness = useAiReadiness('smart');
  const { select, takeNewChatKey, clearNewChatKey, clearSentDraft } = useAssistantSelection();
  const note = useAssistantNote(scope);
  const noteId = note.data?.id;
  const { draft, setDraft } = useAssistantDraft(noteId);
  const createChat = useMutation(orpc.notes.newAssistantNote.mutationOptions());
  const reply = useReplyState(noteId);
  const { history, latest, provenance, work, execution, busy } = reply;
  const context = useQuery(
    orpc.notes.assistantContext.queryOptions({
      input: noteId === undefined ? skipToken : { noteId }
    })
  );
  const mutation = useMutation(orpc.notes.assistantAsk.mutationOptions());
  const stop = useReplyStop(execution, busy);
  const blocked = sendBlocked(readiness, busy, mutation.isPending, history.isSuccess);

  return {
    context,
    createChat,
    selectChat: (id: NoteId) => {
      mutation.reset();
      select(id);
    },
    newChat: () => {
      if (createChat.isPending) return;

      void createChat
        .mutateAsync({ key: takeNewChatKey() })
        .then((created) => {
          clearNewChatKey();
          mutation.reset();
          select(created.id);
        })
        .catch(() => {});
    },
    messages: reply.messages,
    busy,
    ...stop,
    execution,
    history,
    note,
    title: chatTitle(note.data, history.isSuccess && reply.messages.length === 0),
    mutation,
    draft: draft.text,
    readiness,
    blocked,
    error: note.error ?? history.error,
    sendError: mutation.error,
    setupExplained:
      busy ||
      (readiness === 'setup' &&
        needsSetup(execution?.failureKind, providerRefusal(mutation.error))),
    retry: () => {
      [note, history, latest, provenance, work, context].forEach((query) => query.refetch());
    },
    setDraft: (text: string) => {
      if (!mutation.isPending) mutation.reset();

      setDraft({ ...draft, text });
    },
    send: () => {
      const text = draft.text.trim();

      if (blocked || !text) return false;

      const intentKey = draft.intent?.text === text ? draft.intent.key : crypto.randomUUID();

      setDraft({ ...draft, intent: { text, key: intentKey } });

      void mutation
        .mutateAsync({ text, intentKey, noteId })
        .then(() => {
          if (noteId !== undefined) clearSentDraft(noteId, text);
        })
        .catch(() => {});

      return true;
    }
  };
}

/** A scoped panel's own chat, or the selected global chat, which starts at the latest one. */
function useAssistantNote(scope: NoteId | undefined) {
  const { selectedId, select } = useAssistantSelection();
  const global = scope === undefined;
  const globalNote = useQuery(
    orpc.notes.assistantNote.queryOptions({ input: global ? { id: selectedId } : skipToken })
  );
  const scopedNote = useQuery(
    orpc.notes.noteAssistant.queryOptions({ input: global ? skipToken : { noteId: scope } })
  );
  const note = global ? globalNote : scopedNote;
  const latestId = global && selectedId === undefined ? note.data?.id : undefined;
  const removed = globalNote.error instanceof StudyError && globalNote.error.kind === 'not_found';

  useEffect(() => {
    if (latestId !== undefined) select(latestId);
  }, [select, latestId]);

  useEffect(() => {
    if (removed) select(undefined);
  }, [removed, select]);

  return note;
}

/** The chat's committed thread and the execution of the reply still being written, if any. */
function useReplyState(noteId: NoteId | undefined) {
  const history = useAssistantThread(noteId);
  const latest = useQuery(
    orpc.notes.thread.queryOptions({
      input: noteId === undefined ? skipToken : { noteId, limit: 30 }
    })
  );
  const messages = orderedMessages(history.data?.items);
  const pending = latest.data?.items.findLast(pendingReply);
  const provenance = useAssistantReply(pending);
  const requestId = provenance.data?.state === 'available' ? provenance.data.requestId : undefined;
  const retired = provenance.isSuccess && !requestId;
  const work = useQuery(
    orpc.workflows.executions.queryOptions({
      input: requestId ? { correlationId: requestId, limit: 1 } : skipToken
    })
  );
  const execution = work.data?.items[0];

  return {
    history,
    latest,
    messages,
    pending,
    provenance,
    requestId,
    work,
    execution,
    busy: !retired && replyBusy(pending, execution)
  };
}

/** Stops the execution that is writing a reply. */
function useReplyStop(execution: Execution | undefined, busy: boolean) {
  const cancel = useMutation(orpc.workflows.cancelExecution.mutationOptions());

  return {
    canStop: busy && cancellable(execution),
    stop: () => {
      if (execution?.canCancel)
        void cancel.mutateAsync({ id: execution.id, mode: 'safe' }).catch(() => {});
    },
    stopping: cancel.isPending || execution?.status === 'cancelling',
    stopFailed: busy && cancel.isError
  };
}

/** The thread already shows a failure whose way out is the AI models settings. */
function needsSetup(...kinds: (ErrorKind | null | undefined)[]) {
  return kinds.some(needsAiSettings);
}

function cancellable(execution: Execution | undefined) {
  return !!execution?.canCancel && execution.status !== 'cancelling';
}

function sendBlocked(
  readiness: AiReadiness,
  busy: boolean,
  sending: boolean,
  historyReady: boolean
) {
  return readiness !== 'ready' || busy || sending || !historyReady;
}

/** A chat nobody has written in or renamed has no title of its own yet. */
function chatTitle(note: Note | undefined, empty: boolean) {
  return empty && note?.createdAt === note?.updatedAt ? undefined : note?.title;
}

function pendingReply(message: ChatMessage) {
  return (
    message.role === 'assistant' &&
    message.versions.find((version) => version.id === message.activeVersionId)?.status !==
      'complete'
  );
}

function replyBusy(message: ChatMessage | undefined, execution: Execution | undefined) {
  return (
    !!message && (!execution || ['running', 'suspended', 'cancelling'].includes(execution.status))
  );
}

function orderedMessages(messages: readonly ChatMessage[] = []) {
  return [...new Map(messages.map((message) => [message.id, message])).values()].toSorted((a, b) =>
    a.id < b.id ? -1 : 1
  );
}
