/** @file Loads the immutable question and answer context used to grade a response. */

import { StudyError } from '@study/contracts';
import type { QuizAnswerSubmitted, QuizAttemptId, QuizQuestionId } from '@study/contracts';
import { isTextQuestionKind } from '@study/contracts';
import { and, eq, sql } from '@study/db';
import * as s from '@study/db';
import { decodeEvent, encodeEvent, impactToken } from '@study/server';
import type { StoreResources } from '@study/server';

import { makeQuiz } from './quiz.ts';

export const staleGrade = (): never => {
  throw new StudyError('invalid_input', 'stale quiz grade');
};

export function makeGradingSnapshot(resources: StoreResources) {
  const { db } = resources;
  const { attemptRow, published, attemptQuestions } = makeQuiz(resources);

  /** Reads the latest answer submission recorded for one attempt question. */
  function latestSubmission(attemptId: QuizAttemptId, questionId: QuizQuestionId) {
    const latest = db.orm
      .select({ payload: s.workflowEvents.payload })
      .from(s.workflowEvents)
      .where(
        and(
          eq(s.workflowEvents.type, 'QuizAnswerSubmitted'),
          sql`json_extract(${s.workflowEvents.payload}, '$.attemptId') = ${attemptId.toString()}`,
          sql`json_extract(${s.workflowEvents.payload}, '$.questionId') = ${questionId.toString()}`
        )
      )
      .orderBy(sql`rowid DESC`)
      .limit(1)
      .get();
    const stored = latest ? decodeEvent(latest.payload) : null;

    return stored?.type === 'QuizAnswerSubmitted' ? stored : null;
  }

  /** Rejects an event that is no longer the latest submission for its question. */
  function assertLatestSubmission(event: QuizAnswerSubmitted) {
    const stored = latestSubmission(event.attemptId, event.questionId);

    if (!stored || encodeEvent(stored) !== encodeEvent(event)) staleGrade();
  }

  /** Loads the submitted text and reference answer only when the event identity and answer hash still match. */
  function gradingSnapshot(event: QuizAnswerSubmitted, allowGraded = false) {
    assertLatestSubmission(event);

    const attempt = attemptRow(event.attemptId);
    const version = published(attempt.version_id, 'quiz');

    if (!attemptQuestions(attempt.id).some((question) => question.id === event.questionId))
      return staleGrade();

    const row = db.orm
      .select({
        question: s.material_quiz_questions,
        response: s.material_quiz_responses,
        reference: s.material_quiz_open_answers
      })
      .from(s.material_quiz_questions)
      .innerJoin(
        s.material_quiz_responses,
        and(
          eq(s.material_quiz_responses.question_id, s.material_quiz_questions.id),
          eq(s.material_quiz_responses.version_id, s.material_quiz_questions.version_id),
          eq(s.material_quiz_responses.attempt_id, attempt.id)
        )
      )
      .innerJoin(
        s.material_quiz_open_answers,
        eq(s.material_quiz_open_answers.question_id, s.material_quiz_questions.id)
      )
      .innerJoin(
        s.materials,
        and(eq(s.materials.id, version.material_id), eq(s.materials.kind, version.kind))
      )
      .where(
        and(
          eq(s.material_quiz_questions.id, event.questionId),
          eq(s.material_quiz_questions.version_id, version.id)
        )
      )
      .get();

    if (
      !row ||
      !isTextQuestionKind(row.question.kind) ||
      row.response.question_kind !== row.question.kind ||
      !row.response.answer?.trim() ||
      !row.reference.reference_answer.trim() ||
      (!allowGraded && row.response.score !== null)
    )
      return staleGrade();

    if (impactToken([row.response.answer, event.eventId]) !== event.answerHash) return staleGrade();

    return {
      attemptId: attempt.id,
      questionId: row.question.id,
      versionId: version.id,
      materialId: version.material_id,
      prompt: row.question.prompt,
      referenceAnswer: row.reference.reference_answer,
      learnerAnswer: row.response.answer
    };
  }

  return { gradingSnapshot, latestSubmission };
}
