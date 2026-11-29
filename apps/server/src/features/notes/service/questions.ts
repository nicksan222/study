/** @file Owns questions within this feature. */

import type { ChatMessage, replyRequestSchema } from '@study/contracts';
import { NoteMode } from '@study/contracts';
import type { Transaction } from '@study/server';

import { NoteModeStore } from '#server/features/notes/store/assistant';
import { MessageStore } from '#server/features/notes/store/message';
import { QuestionStore } from '#server/features/notes/store/questions';
import { correlatedExecutions } from '#server/features/workflows/index';

/** Schedules replay-safe detection only when the saved note is eligible. */
export function scheduleQuestion(tx: Transaction, message: ChatMessage, reclassify = false) {
  if (tx.store(NoteModeStore).noteMode(message.noteId) === NoteMode.Assistant) return;

  const versionId = message.activeVersionId;

  if (!versionId || !questionEligible(message)) return;

  if (
    !reclassify &&
    tx
      .store(QuestionStore)
      .questionSnapshot({ messageId: message.id, expectedActiveVersionId: versionId }).scheduled
  )
    return;

  emitQuestionRequest(
    tx,
    message,
    versionId,
    reclassify ? crypto.randomUUID() : `question/${message.id}/${versionId}`
  );
}

/** Persists question follow-up work atomically with the classification or capture it belongs to. */
function emitQuestionRequest(
  tx: Transaction,
  message: ChatMessage,
  versionId: NonNullable<ChatMessage['activeVersionId']>,
  eventId: string
) {
  tx.emit({
    type: 'NoteQuestionRequested',
    eventId,
    causationId: null,
    correlationId: `question/${message.id}/${versionId}`,
    inputVersion: 1,
    depth: 0,
    noteId: message.noteId,
    messageId: message.id,
    versionId
  });
}

/** Keeps explicit reply requests reusable without imposing automatic-question publication rules. */
export function retainExplicitQuestionAnswer(
  tx: Transaction,
  message: ChatMessage,
  answer: typeof replyRequestSchema.Type
) {
  if (message.role === 'user' && message.format !== 'document' && message.activeVersionId)
    tx.store(QuestionStore).retainQuestionAnswer({
      messageId: message.id,
      expectedActiveVersionId: message.activeVersionId,
      answer,
      guard: false
    });
}

/** Allows a new request only after unfinished answer work has settled unsuccessfully. */
export function questionAnswerRetryable(tx: Transaction, receipt: typeof replyRequestSchema.Type) {
  const answer = tx.store(MessageStore).message(receipt.messageId);
  const version = answer.versions.find((v) => v.id === receipt.versionId);

  if (version?.status === 'complete') return false;

  const runs = correlatedExecutions(tx, receipt.requestId);

  return (
    runs.length > 0 &&
    runs.every(
      (run) =>
        (run.status === 'completed' && run.outcome === 'failure') || run.status === 'cancelled'
    )
  );
}

/** Attachment-only and manually classified notes never consume background detection work. */
function questionEligible(message: ChatMessage) {
  const text =
    message.versions.find((version) => version.id === message.activeVersionId)?.text ?? '';

  return (
    message.role === 'user' &&
    message.format !== 'document' &&
    message.question?.origin !== 'manual' &&
    !!text.trim()
  );
}
