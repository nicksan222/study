/** @file Commits manual question classification and its answer request together. */

import type { setMessageKindInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { MessageStore } from '#server/features/notes/store/message';
import { QuestionStore } from '#server/features/notes/store/questions';

import { requestQuestionAnswer } from './answer-question.ts';

export function setMessageKind(input: typeof setMessageKindInputSchema.Type) {
  return transaction((tx) => {
    tx.store(QuestionStore).setQuestionKind(input);

    if (input.kind === 'question') requestQuestionAnswer(tx, input);

    return tx.store(MessageStore).message(input.messageId);
  });
}
