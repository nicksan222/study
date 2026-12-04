/** @file Reads and writes quiz attempts: starting, answering, grading and finishing them. */

import type {
  QuizAnswerSubmitted,
  answerQuestionInputSchema,
  attemptsInputSchema,
  publishGradeInputSchema
} from '@study/contracts';
import * as s from '@study/db';
import { and, desc, eq, lt } from '@study/db';
import { cursorPage } from '@study/server';
import type { StoreResources } from '@study/server';

import { makeAnswerQuestion } from './answer-question.ts';
import { makeFinishQuiz } from './finish-quiz.ts';
import { makeGradeResponse } from './grade-response.ts';
import { makeGradingSnapshot, staleGrade } from './grading-snapshot.ts';
import { makeMaterialProgress } from './material-progress.ts';
import { projectMaterialScope } from './project-scope.ts';
import { makeQuiz } from './quiz.ts';
import { makeStartQuiz } from './start-quiz.ts';

const quizAttempts = s.material_quiz_attempts;

/** Quiz attempt row access over one transaction. */
export function makeAttemptRows(resources: StoreResources) {
  const { db } = resources;
  const { attemptView } = makeQuiz(resources);
  const { answerQuestion } = makeAnswerQuestion(resources);
  const { finishQuiz } = makeFinishQuiz(resources);
  const { settleGrade } = makeGradeResponse(resources);
  const { startQuiz } = makeStartQuiz(resources);
  const { gradingSnapshot, latestSubmission } = makeGradingSnapshot(resources);
  const { materialProgress } = makeMaterialProgress(resources);

  return {
    /** The attempt with its questions, or `not_found`. */
    attempt: attemptView,

    /** One page of attempts, newest first, optionally within a project or material. */
    attempts({ projectId, materialId, cursor, limit }: typeof attemptsInputSchema.Type) {
      const rows = db.orm
        .select({
          attempt: {
            id: quizAttempts.id,
            version_id: quizAttempts.version_id,
            status: quizAttempts.status,
            started_at: quizAttempts.started_at,
            finished_at: quizAttempts.finished_at
          },
          materialId: s.material_versions.material_id
        })
        .from(quizAttempts)
        .innerJoin(s.material_versions, eq(s.material_versions.id, quizAttempts.version_id))
        .where(
          and(
            projectMaterialScope(db, projectId),
            materialId ? eq(s.material_versions.material_id, materialId) : undefined,
            cursor ? lt(quizAttempts.id, cursor) : undefined
          )
        )
        .orderBy(desc(quizAttempts.id))
        .limit(limit + 1)
        .all();

      return cursorPage(rows, limit, (row) => row.attempt.id);
    },

    materialProgress,

    /** The question and answer an open-answer grade is computed from. */
    gradingSnapshot: (event: QuizAnswerSubmitted) => gradingSnapshot(event),

    answerQuestion: (input: typeof answerQuestionInputSchema.Type) => answerQuestion(input),

    finishQuiz,

    startQuiz,

    /** Settle a grade for the latest submission; a stale or already graded answer is unchanged. */
    publishGrade(input: typeof publishGradeInputSchema.Type) {
      const event = latestSubmission(input.attemptId, input.questionId);

      if (!event || event.answerHash !== input.expectedAnswerHash) return staleGrade();

      gradingSnapshot(event, true);
      const response = db.orm.query.material_quiz_responses
        .findFirst({
          where: { attempt_id: input.attemptId, question_id: input.questionId },
          columns: { score: true }
        })
        .sync();

      if (response?.score !== null && response?.score !== undefined)
        return attemptView(input.attemptId);

      return settleGrade(input);
    }
  };
}
