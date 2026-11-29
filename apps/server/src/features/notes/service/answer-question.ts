/** @file Requests or reuses an answer for an exact question version. */

import type { questionVersionInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { MessageStore } from '#server/features/notes/store/message';
import { QuestionAnswerStore, QuestionStore } from '#server/features/notes/store/questions';
import { ReplyStore } from '#server/features/notes/store/reply-operations';

import { captureContext } from './context.ts';
import { emitReplyRequest } from './generation-events.ts';
import { questionAnswerRetryable } from './questions.ts';

/** Reuses an existing answer or captures the exact question version for generation. */
export function requestQuestionAnswer(
  tx: Transaction,
  input: typeof questionVersionInputSchema.Type
) {
  const existing = tx.store(QuestionAnswerStore).findQuestionAnswer(input);

  if (Option.isSome(existing)) {
    if (!questionAnswerRetryable(tx, existing.value)) return existing.value;

    tx.store(QuestionStore).retireQuestionAnswer(input);
  }

  const message = tx.store(MessageStore).message(input.messageId);
  const intentKey = `question/${message.id}/${input.expectedActiveVersionId}/${crypto.randomUUID()}`;
  const context = captureContext(
    tx,
    {
      noteId: message.noteId,
      threadRoot: message.threadRoot ?? undefined,
      throughMessageId: message.id,
      intentKey,
      instruction: '',
      preferences: {}
    },
    crypto.randomUUID(),
    true
  );

  if (
    context.messages.at(-1)?.messageId !== message.id ||
    context.messages.at(-1)?.versionId !== input.expectedActiveVersionId
  )
    throw new StudyError('invalid_input', 'Question context changed');

  const result = tx.store(ReplyStore).requestQuestionReply({
    noteId: message.noteId,
    threadRoot: message.threadRoot ?? undefined,
    requestId: context.requestId,
    context
  });

  tx.store(QuestionStore).retainQuestionAnswer({ ...input, answer: result });
  emitReplyRequest(tx, result, 'reply');

  return result;
}

export function answerQuestion(input: typeof questionVersionInputSchema.Type) {
  return transaction((tx) => requestQuestionAnswer(tx, input));
}
