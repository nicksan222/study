/** @file Reads and writes endless practice: its control, slots, publication, answers and retries. */

import type {
  ErrorKind,
  MaterialVersionId,
  ProjectId,
  QuizSettings,
  answerPracticeQuestionInputSchema,
  quizAttemptSchema,
  startPracticeInputSchema
} from '@study/contracts';
import * as s from '@study/db';
import { eq } from '@study/db';
import { requireRow, invalid } from '@study/server';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { makeAnswerQuestion } from './answer-question.ts';
import { makePracticeFailures } from './practice-failures.ts';
import { makePracticePublication } from './practice-publication.ts';
import { makePracticeQueries } from './practice-queries.ts';
import { makePracticeReservations } from './practice-reservations.ts';
import type { Slot } from './practice-schemas.ts';
import { generationEventId, inputsCodec, slots } from './practice-schemas.ts';
import { makeQuiz } from './quiz.ts';

type PracticeAnswer = (typeof answerPracticeQuestionInputSchema.Type)['answer'];

/** A practice slot's terminal generation failure, reported by its owning workflow. */
export type PracticeSlotFailure = {
  slotId: string;
  projectId: ProjectId;
  generationEventId: string;
  errorKind: ErrorKind;
};

/** Practice row access over one transaction. */
export function makePracticeRows(resources: StoreResources) {
  const { db } = resources;
  const { failureKind } = makePracticeFailures(resources);
  const { control, view, activeSlot, practice, answerSlot } = makePracticeQueries(resources);
  const { start, stop, refill } = makePracticeReservations(resources);
  const { publish } = makePracticePublication(resources);
  const { attemptView } = makeQuiz(resources);
  const { answerQuestion } = makeAnswerQuestion(resources);

  const assertRetrySlot = (row: Slot | undefined) => {
    if (
      !row ||
      !control(row.project_id)?.enabled ||
      control(row.project_id)?.epoch !== row.epoch ||
      row.status !== 'pending'
    )
      invalid('practice slot is inactive');

    return row;
  };

  return {
    practice,

    /** The project's practice control, if practice was ever started. */
    practiceControl(projectId: ProjectId) {
      const row = control(projectId);

      return row && { projectId: row.project_id, epoch: row.epoch, enabled: row.enabled };
    },

    /** The slot while it is pending in the project's active practice epoch. */
    activePracticeSlot: activeSlot,

    /** Every slot's captured inputs still decode, so a backup can restore them. */
    assertPracticeQuiescent() {
      const decode = Schema.decodeUnknownSync(inputsCodec);

      for (const row of db.orm.select().from(slots).all()) decode(row.inputs);
    },

    /** The reserved slot ids of a newly started practice, or none when already enabled. */
    startPractice({ projectId, inputs }: typeof startPracticeInputSchema.Type) {
      return start(projectId, inputs);
    },

    stopPractice: stop,

    publishPracticeSlot(
      slotId: string,
      versionId: MaterialVersionId,
      feedbackTiming: QuizSettings['feedbackTiming']
    ): typeof quizAttemptSchema.Type | null {
      return publish(slotId, versionId, feedbackTiming);
    },

    /** Answer a ready slot once, refilling practice; a repeated identical answer is idempotent. */
    answerPracticeSlot(slotId: string, answer: PracticeAnswer) {
      const row = answerSlot(slotId);
      const attempt = attemptView(row.attempt_id!);

      if (!attempt.questions[0]) invalid('invalid practice attempt');

      const questionId = attempt.questions[0].id;

      if (row.status === 'answered') {
        if (!sameAnswer(attempt.questions[0].answer, answer))
          invalid('practice answer differs from the committed response');

        return { attempt, slotId: null, projectId: row.project_id, epoch: row.epoch, questionId };
      }

      if (attempt.status !== 'in_progress') invalid('invalid practice attempt');

      const result = answerQuestion({ attemptId: row.attempt_id!, questionId, answer }, row.id);

      return {
        attempt: result,
        slotId: refill(row),
        projectId: row.project_id,
        epoch: row.epoch,
        questionId
      };
    },

    /** Request another generation attempt for a failed slot. */
    retryPracticeSlot(slotId: string) {
      const row = assertRetrySlot(db.orm.select().from(slots).where(eq(slots.id, slotId)).get());
      const scope = db.orm
        .select()
        .from(s.material_generation_scopes)
        .where(eq(s.material_generation_scopes.id, row.epoch))
        .get();

      if (scope && (!scope.enabled || scope.project_id !== row.project_id))
        invalid('practice generation scope is closed');

      const failure = failureKind(row);

      if (!failure) {
        if (row.generation_attempt > 0n) return { slot: view(row, null), requested: false };

        invalid('practice slot has not failed');
      }

      if (!row.failure_kind)
        db.orm.update(slots).set({ failure_kind: failure }).where(eq(slots.id, row.id)).run();

      const updated = requireRow(
        db.orm
          .update(slots)
          .set({ generation_attempt: row.generation_attempt + 1n, failure_kind: null })
          .where(eq(slots.id, row.id))
          .returning()
          .get()
      );

      return { slot: view(updated, null), requested: true };
    },

    /** Whether the failure was recorded against the slot's current generation attempt. */
    failPracticeSlot(input: PracticeSlotFailure) {
      const row = db.orm.select().from(slots).where(eq(slots.id, input.slotId)).get();

      if (
        !row ||
        row.project_id !== input.projectId ||
        row.status !== 'pending' ||
        generationEventId(row) !== input.generationEventId
      )
        return false;

      const current = control(row.project_id);

      if (!current?.enabled || current.epoch !== row.epoch) return false;

      db.orm.update(slots).set({ failure_kind: input.errorKind }).where(eq(slots.id, row.id)).run();

      return true;
    }
  };
}

/** Compares retry payloads with the committed answer, treating choice selections as an unordered set. */
function sameAnswer(
  previous: (typeof quizAttemptSchema.Type)['questions'][number]['answer'],
  answer: PracticeAnswer
) {
  return previous?.type === 'open' && answer.type === 'open'
    ? previous.answer === answer.answer
    : previous?.type === 'choice' && answer.type === 'choice'
      ? previous.choiceIds.length === answer.choiceIds.length &&
        previous.choiceIds.every((id) => answer.type === 'choice' && answer.choiceIds.includes(id))
      : false;
}
