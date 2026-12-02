/** @file Owns quiz attempt persistence: starting, answering, grading and finishing attempts. */

import {
  StudyError,
  answerQuestionInputSchema,
  attemptInputSchema,
  attemptSummarySchema,
  attemptsInputSchema,
  gradeResponseInputSchema,
  gradingSnapshotSchema,
  materialProgressInputSchema,
  materialProgressSchema,
  publishGradeInputSchema,
  quizAnswerSubmittedSchema,
  quizAttemptCompletedSchema,
  quizAttemptIdSchema,
  quizAttemptInProgressSchema,
  quizAttemptSchema,
  reviewSettingsSchema,
  startQuizInputSchema
} from '@study/contracts';
import * as s from '@study/db';
import { and, desc, eq, lt } from '@study/db';
import { cursorPage, defineStore, storeMutation, storeQuery } from '@study/server';
import { Option, Schema } from 'effect';

import { makeAnswerQuestion } from './answer-question.ts';
import { makeFinishQuiz } from './finish-quiz.ts';
import { makeGradeResponse } from './grade-response.ts';
import { makeGradingSnapshot, staleGrade } from './grading-snapshot.ts';
import { makeMaterialProgress } from './material-progress.ts';
import { projectMaterialScope } from './project-scope.ts';
import { makeQuiz } from './quiz.ts';
import { makeStartQuiz } from './start-quiz.ts';

export const optional = <T>(f: () => T) => {
  try {
    return Option.some(f());
  } catch (e) {
    if (e instanceof StudyError && e.kind === 'not_found') return Option.none<T>();

    throw e;
  }
};

export const AttemptStore = defineStore({
  name: 'study/LearningAttemptStore',
  entity: { singular: 'attempt', plural: 'attempts' },
  make: (resources) => {
    const { db } = resources;
    const { attemptView } = makeQuiz(resources);
    const { answerQuestion } = makeAnswerQuestion(resources);
    const { finishQuiz } = makeFinishQuiz(resources);
    const { gradeResponse, settleGrade } = makeGradeResponse(resources);
    const { startQuiz } = makeStartQuiz(resources);
    const { gradingSnapshot, latestSubmission } = makeGradingSnapshot(resources);
    const { materialProgress } = makeMaterialProgress(resources);

    return {
      queries: {
        attempt: storeQuery({
          role: 'required',
          input: quizAttemptIdSchema,
          output: quizAttemptSchema,
          run: attemptView
        }),
        findAttempt: storeQuery({
          role: 'optional',
          input: quizAttemptIdSchema,
          output: Schema.Option(quizAttemptSchema),
          run: (id) => optional(() => attemptView(id))
        }),
        attempts: storeQuery({
          role: 'collection',
          input: attemptsInputSchema,
          output: Schema.Struct({
            items: Schema.Array(attemptSummarySchema),
            nextCursor: Schema.NullOr(quizAttemptIdSchema)
          }),
          run: (input) => {
            const rows = db.orm
              .select({
                attempt: s.material_quiz_attempts,
                materialId: s.material_versions.material_id
              })
              .from(s.material_quiz_attempts)
              .innerJoin(
                s.material_versions,
                eq(s.material_versions.id, s.material_quiz_attempts.version_id)
              )
              .where(
                and(
                  projectMaterialScope(db, input.projectId),
                  input.materialId
                    ? eq(s.material_versions.material_id, input.materialId)
                    : undefined,
                  input.cursor ? lt(s.material_quiz_attempts.id, input.cursor) : undefined
                )
              )
              .orderBy(desc(s.material_quiz_attempts.id))
              .limit(input.limit + 1)
              .all();

            return cursorPage(rows, input.limit, (row) => row.attempt.id);
          }
        }),
        materialProgress: storeQuery({
          role: 'required',
          input: Schema.Struct({
            ...materialProgressInputSchema.fields,
            ...reviewSettingsSchema.fields
          }),
          output: Schema.Array(materialProgressSchema),
          run: (input) => materialProgress(input.materialIds, input.newCardsPerDay)
        }),
        gradingSnapshot: storeQuery({
          role: 'required',
          input: quizAnswerSubmittedSchema,
          output: gradingSnapshotSchema,
          run: (input) => gradingSnapshot(input)
        })
      },
      mutations: {
        answerQuestion: storeMutation({
          changes: ['learning'],
          input: answerQuestionInputSchema,
          output: quizAttemptInProgressSchema,
          run: (input) => answerQuestion(input)
        }),
        finishQuiz: storeMutation({
          changes: ['learning'],
          input: attemptInputSchema,
          output: quizAttemptCompletedSchema,
          run: finishQuiz
        }),
        gradeResponse: storeMutation({
          changes: ['learning'],
          input: gradeResponseInputSchema,
          output: quizAttemptInProgressSchema,
          run: gradeResponse
        }),
        startQuiz: storeMutation({
          changes: ['learning'],
          input: startQuizInputSchema,
          output: quizAttemptInProgressSchema,
          run: startQuiz
        }),
        publishGrade: storeMutation({
          changes: ['learning'],
          input: publishGradeInputSchema,
          output: quizAttemptSchema,
          run: (input) => {
            const event = latestSubmission(input.attemptId, input.questionId);

            if (!event || event.answerHash !== input.expectedAnswerHash) return staleGrade();

            gradingSnapshot(event, true);
            const response = db.orm
              .select()
              .from(s.material_quiz_responses)
              .where(
                and(
                  eq(s.material_quiz_responses.attempt_id, input.attemptId),
                  eq(s.material_quiz_responses.question_id, input.questionId)
                )
              )
              .get();

            if (response?.score !== null && response?.score !== undefined)
              return attemptView(input.attemptId);

            return settleGrade(input);
          }
        })
      }
    };
  }
});
