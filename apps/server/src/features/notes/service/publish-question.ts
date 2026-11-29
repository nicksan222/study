/** @file Commits question detection before requesting any automatic answer. */

import type { questionClassificationSchema, questionVersionInputSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';
import { Effect } from 'effect';

import { QuestionStore } from '#server/features/notes/store/questions';
import { workspacePreferences } from '#server/features/settings/index';

import { requestQuestionAnswer } from './answer-question.ts';

export const publishQuestion = Effect.fnUntraced(function* (
  input: typeof questionVersionInputSchema.Type & typeof questionClassificationSchema.Type
) {
  yield* publicationTransaction((tx) => {
    tx.store(QuestionStore).publishQuestion(input);
  });

  if (input.kind !== 'question') return;

  const preferences = yield* workspacePreferences();

  if (preferences.autoAnswerQuestions)
    yield* publicationTransaction((tx) => {
      requestQuestionAnswer(tx, input);
    });
});
