import { StudyError } from '@study/contracts';
import type { NoteId, ChatMessage, Note, executionSchema } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { useEffect } from 'react';

import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import type { AiReadiness } from '#client/lib/ai-readiness.ts';

import { useAssistantChats, useAssistantReply, useAssistantThread } from './assistant.queries';
import { useAssistantDraft, useAssistantSelection } from './note';

/** Reads committed history and keeps idempotent sends recoverable after transport failures. */
export function useAssistant(scope?: NoteId) {
  const readiness = useAiReadiness('smart');
  const { select, takeNewChatKey, clearNewChatKey, clearSentDraft } = useAssistantSelection();
  const note = useAssistantNote(scope);
  const noteId = note.data?.id;
  const { draft, setDraft } = useAssistantDraft(noteId);
  const chats = useAssistantChats(scope === undefined);
  const createChat = rpc.notes.newAssistantNote.useMutation();
  const reply = useReplyState(noteId);
  const { history, latest, provenance, work, execution, busy } = reply;
  const context = rpc.notes.assistantContext.useQuery(
    noteId === undefined ? undefined : { noteId }
  );
  const mutation = rpc.notes.assistantAsk.useMutation();
  const cancel = rpc.workflows.cancelExecution.useMutation();
  const blocked = sendBlocked(readiness, busy, mutation.isPending, history.isSuccess);

  return {
    chats,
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
    canStop: busy && cancellable(execution),
    stop: () => {
      if (execution?.canCancel)
        void cancel.mutateAsync({ id: execution.id, mode: 'safe' }).catch(() => {});
    },
    stopping: cancel.isPending || execution?.status === 'cancelling',
    pending: reply.pending,
    requestId: reply.requestId,
    execution,
    history,
    note,
    title: chatTitle(note.data, history.isSuccess && reply.messages.length === 0),
    mutation,
    draft: draft.text,
    readiness,
    blocked,
    error: [note, history, mutation, provenance, work, cancel].find((result) => result.error)
      ?.error,
    retry: () => {
      if (mutation.isError) mutation.reset();

      [note, history, latest, provenance, work, chats, context].forEach((query) => query.refetch());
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
  const globalNote = rpc.notes.assistantNote.useQuery(global ? { id: selectedId } : undefined);
  const scopedNote = rpc.notes.noteAssistant.useQuery(global ? undefined : { noteId: scope });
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
  const latest = rpc.notes.thread.useQuery(
    noteId === undefined ? undefined : { noteId, limit: 30 }
  );
  const messages = orderedMessages(history.data?.pages.flatMap((page) => page.items));
  const pending = latest.data?.items.findLast(pendingReply);
  const provenance = useAssistantReply(pending);
  const { requestId, work } = useReplyExecution(provenance.data);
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
    busy: replyBusy(pending, execution)
  };
}

function cancellable(execution: typeof executionSchema.Type | undefined) {
  return !!execution?.canCancel && execution.status !== 'cancelling';
}

/** A chat nobody has written in or renamed has no title of its own yet. */
function chatTitle(note: Note | undefined, empty: boolean) {
  return empty && note?.createdAt === note?.updatedAt ? undefined : note?.title;
}

function sendBlocked(
  readiness: AiReadiness,
  busy: boolean,
  sending: boolean,
  historyReady: boolean
) {
  return readiness !== 'ready' || busy || sending || !historyReady;
}

function pendingReply(message: ChatMessage) {
  return (
    message.role === 'assistant' &&
    message.versions.find((version) => version.id === message.activeVersionId)?.status !==
      'complete'
  );
}

function replyBusy(
  message: ChatMessage | undefined,
  execution: typeof executionSchema.Type | undefined
) {
  return (
    !!message && (!execution || ['running', 'suspended', 'cancelling'].includes(execution.status))
  );
}

function orderedMessages(messages: readonly ChatMessage[] = []) {
  return [...new Map(messages.map((message) => [message.id, message])).values()].toSorted((a, b) =>
    a.id < b.id ? -1 : 1
  );
}

function useReplyExecution(provenance: ReturnType<typeof useAssistantReply>['data']) {
  const requestId = provenance?.state === 'available' ? provenance.requestId : undefined;
  const work = rpc.workflows.executions.useQuery(
    requestId ? { correlationId: requestId, limit: 1 } : undefined
  );

  return { requestId, work };
}
