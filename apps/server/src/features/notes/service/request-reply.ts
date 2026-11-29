/** @file Captures retained note context and emits an idempotent reply request. */

import type { replyRequestInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { NoteContextIntentStore } from '#server/features/notes/store/context-intents';
import { MessageStore } from '#server/features/notes/store/message';
import { ReplyStore } from '#server/features/notes/store/reply-operations';
import { ReplyRequestStore } from '#server/features/notes/store/reply-requests';

import { assertCapturedTarget, captureContext } from './context.ts';
import { emitReplyRequest } from './generation-events.ts';
import { retainExplicitQuestionAnswer } from './questions.ts';

export function requestReply(input: typeof replyRequestInputSchema.Type) {
  return transaction((tx) => {
    const intent = {
      noteId: input.noteId,
      threadRoot: input.threadRoot,
      intentKey: input.intentKey ?? crypto.randomUUID(),
      instruction: input.instruction ?? '',
      preferences: input.preferences ?? {}
    };

    const existing = tx.store(NoteContextIntentStore).findNoteContextIntent(intent);

    if (Option.isSome(existing)) {
      const previous = tx
        .store(ReplyRequestStore)
        .findReplyRequest({ requestId: existing.value.requestId });

      if (Option.isSome(previous)) {
        for (const target of existing.value.inputs) assertCapturedTarget(tx, target);

        return previous.value;
      }

      throw new StudyError('not_found', 'Captured reply request is unavailable');
    }

    tx.store(ReplyStore).prepareReply(input);

    const context = captureContext(tx, intent, crypto.randomUUID(), true);

    const requestId = context.requestId;

    const previous = tx.store(ReplyRequestStore).findReplyRequest({ requestId });

    if (Option.isSome(previous)) return previous.value;

    const result = tx.store(ReplyStore).requestReply({ ...input, requestId, context });

    const target = context.messages.at(-1);

    if (target?.role === 'user')
      retainExplicitQuestionAnswer(tx, tx.store(MessageStore).message(target.messageId), result);

    emitReplyRequest(tx, result, 'reply');

    return result;
  });
}
