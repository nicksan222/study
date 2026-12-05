import { Injectable } from '@nestjs/common';
import {
  contentInputKey,
  contentInputSchema,
  defaultQuizSettings,
  materialGenerationPayloadSchema
} from '@study/contracts';
import type {
  AnswerQuestionInput,
  ContentInput,
  ErrorKind,
  MaterialVersionId,
  Practice,
  PracticeSlot,
  ProjectId,
  QuizAttempt,
  QuizAttemptInProgress,
  QuizQuestionId,
  QuizSettings
} from '@study/contracts';
import { z } from 'zod';

import type { Transaction } from '../core/database/database.service.ts';
import { and, desc, eq, inArray, sql } from '../core/database/index.ts';
import * as s from '../core/database/index.ts';
import { contentInputColumns } from '../core/database/learning-content.ts';
import { parseStored, stringify } from '../core/workflows/schema-json.service.ts';
import { LearningRepository, invalid, required } from './learning.repository.ts';

type QuestionRow = typeof s.material_quiz_questions.$inferSelect;

type SlotRow = typeof s.learning_practice_slots.$inferSelect;

/** A committed practice answer, with the slot reserved to replace it when it was new. */
interface PracticeAnswer {
  readonly attempt: QuizAttempt;
  readonly slotId: string | null;
  readonly projectId: ProjectId;
  readonly epoch: string;
  readonly questionId: QuizQuestionId;
}

const storedInputsSchema = z.array(contentInputSchema);

function validPracticeQuestion(kind: SlotRow['kind'], questions: QuestionRow[]) {
  const [question] = questions;

  return (
    questions.length === 1 &&
    question !== undefined &&
    (kind === 'open'
      ? question.kind === 'open'
      : ['single_choice', 'multiple_choice'].includes(question.kind))
  );
}

function sameAnswer(
  previous: QuizAttemptInProgress['questions'][number]['answer'],
  answer: AnswerQuestionInput['answer']
): boolean {
  if (previous?.type === 'open' && answer.type === 'open') return previous.answer === answer.answer;

  if (previous?.type === 'choice' && answer.type === 'choice')
    return (
      previous.choiceIds.length === answer.choiceIds.length &&
      previous.choiceIds.every((id) => answer.choiceIds.includes(id))
    );

  return false;
}

/** The outbox event id of a slot's current generation attempt. */
function generationEventId(row: Pick<SlotRow, 'id' | 'generation_attempt'>): string {
  return row.generation_attempt === 0n ? row.id : `${row.id}/retry/${row.generation_attempt}`;
}

@Injectable()
export class PracticeRepository {
  constructor(private readonly quizzes: LearningRepository) {}

  // Practice

  private slot(tx: Transaction, slotId: string) {
    return tx.orm
      .select()
      .from(s.learning_practice_slots)
      .where(eq(s.learning_practice_slots.id, slotId))
      .get();
  }

  control(tx: Transaction, projectId: ProjectId) {
    return tx.orm
      .select()
      .from(s.learning_practice_controls)
      .where(eq(s.learning_practice_controls.project_id, projectId))
      .get();
  }

  private view(row: SlotRow, failure: ErrorKind | null = row.failure_kind): PracticeSlot {
    return {
      slotId: row.id,
      projectId: row.project_id,
      epoch: row.epoch,
      ordinal: row.ordinal,
      kind: row.kind,
      status: row.status === 'pending' && failure ? 'failed' : row.status,
      generationAttempt: row.generation_attempt,
      failureKind: row.status === 'pending' ? failure : null,
      inputs: parseStored(storedInputsSchema, row.inputs),
      versionId: row.version_id,
      attemptId: row.attempt_id
    };
  }

  private executionStatus(tx: Transaction) {
    return tx.orm
      .select({ status: s.workflow_instances.status })
      .from(s.workflowReceipts)
      .innerJoin(s.workflow_instances, eq(s.workflow_instances.id, s.workflowReceipts.executionId));
  }

  /**
   * Why a pending slot's generation stopped, if it did. A recorded kind wins; otherwise a
   * terminal generation run, or a terminal preparation run when no generation was queued.
   * Stored run errors do not keep their kind, so a failed run reads as `internal`.
   */
  private failureKind(tx: Transaction, row: SlotRow): ErrorKind | null {
    if (row.status !== 'pending') return null;

    if (row.failure_kind) return row.failure_kind;

    const eventId = generationEventId(row);
    const execution = this.executionStatus(tx)
      .where(
        and(
          eq(s.workflowReceipts.eventId, eventId),
          eq(s.workflowReceipts.subscription, 'materials/generation')
        )
      )
      .get();

    if (execution) return terminalFailure(execution.status);

    // A committed generation event is durable work even before it is delivered.
    const queued = tx.orm
      .select({ id: s.workflowEvents.eventId })
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.eventId, eventId))
      .get();

    if (queued) return null;

    const preparation = this.executionStatus(tx)
      .innerJoin(s.workflowEvents, eq(s.workflowEvents.eventId, s.workflowReceipts.eventId))
      .where(
        and(
          eq(s.workflowReceipts.subscription, 'learning/practice-slot'),
          eq(s.workflowEvents.correlationId, row.id),
          sql`COALESCE(json_extract(${s.workflowEvents.payload}, '$.generationAttempt'), 0) = ${row.generation_attempt}`
        )
      )
      .orderBy(desc(s.workflowEvents.createdAt), desc(s.workflowEvents.eventId))
      .limit(1)
      .get();

    return preparation ? terminalFailure(preparation.status) : null;
  }

  practice(tx: Transaction, projectId: ProjectId): Practice {
    const current = this.control(tx, projectId);
    const rows = current
      ? tx.orm
          .select()
          .from(s.learning_practice_slots)
          .where(
            and(
              eq(s.learning_practice_slots.project_id, projectId),
              eq(s.learning_practice_slots.epoch, current.epoch),
              inArray(s.learning_practice_slots.status, ['pending', 'ready'])
            )
          )
          .orderBy(s.learning_practice_slots.ordinal)
          .limit(2)
          .all()
      : [];

    return {
      projectId,
      enabled: current?.enabled ?? false,
      epoch: current?.epoch ?? null,
      slots: rows.map((row) => this.view(row, this.failureKind(tx, row)))
    };
  }

  /** A pending slot of the running practice session, or null. */
  activeSlot(tx: Transaction, slotId: string): PracticeSlot | null {
    const row = this.slot(tx, slotId);

    if (!row) return null;

    return this.pendingInSession(tx, row) ? this.view(row, this.failureKind(tx, row)) : null;
  }

  private pendingInSession(tx: Transaction, row: SlotRow): boolean {
    const current = this.control(tx, row.project_id);

    return Boolean(current?.enabled && current.epoch === row.epoch && row.status === 'pending');
  }

  private reserve(
    tx: Transaction,
    projectId: ProjectId,
    epoch: string,
    ordinal: bigint,
    inputs: readonly ContentInput[]
  ): string {
    const id = crypto.randomUUID();

    tx.orm
      .insert(s.learning_practice_slots)
      .values({
        id,
        project_id: projectId,
        epoch,
        ordinal,
        kind: ordinal % 3n === 2n ? 'open' : 'choice',
        status: 'pending',
        inputs: stringify([...inputs])
      })
      .run();

    for (const [position, input] of inputs.entries())
      tx.orm
        .insert(s.learning_practice_inputs)
        .values({ slot_id: id, position: BigInt(position), ...contentInputColumns(input) })
        .run();

    return id;
  }

  /** Opens a practice session with two reserved slots; a running session is left unchanged. */
  startPractice(tx: Transaction, projectId: ProjectId, inputs: readonly ContentInput[]): string[] {
    if (this.control(tx, projectId)?.enabled) return [];

    if (
      !inputs.length ||
      inputs.length > 20 ||
      new Set(inputs.map(contentInputKey)).size !== inputs.length
    )
      invalid('invalid practice inputs');

    const epoch = crypto.randomUUID();

    tx.orm
      .insert(s.learning_practice_controls)
      .values({ project_id: projectId, epoch, enabled: true })
      .onConflictDoUpdate({
        target: s.learning_practice_controls.project_id,
        set: { epoch, enabled: true }
      })
      .run();

    return [
      this.reserve(tx, projectId, epoch, 0n, inputs),
      this.reserve(tx, projectId, epoch, 1n, inputs)
    ];
  }

  /** Closes a practice session and cancels its open slots. */
  stopPractice(tx: Transaction, projectId: ProjectId, epoch: string): void {
    const session = and(
      eq(s.learning_practice_slots.project_id, projectId),
      eq(s.learning_practice_slots.epoch, epoch)
    );

    tx.orm
      .update(s.learning_practice_controls)
      .set({ enabled: false })
      .where(
        and(
          eq(s.learning_practice_controls.project_id, projectId),
          eq(s.learning_practice_controls.epoch, epoch)
        )
      )
      .run();
    tx.orm
      .update(s.learning_practice_slots)
      .set({ status: 'cancelled' })
      .where(and(session, inArray(s.learning_practice_slots.status, ['pending', 'ready'])))
      .run();
    tx.orm
      .delete(s.learning_practice_inputs)
      .where(
        inArray(
          s.learning_practice_inputs.slot_id,
          tx.orm
            .select({ id: s.learning_practice_slots.id })
            .from(s.learning_practice_slots)
            .where(and(session, eq(s.learning_practice_slots.status, 'cancelled')))
        )
      )
      .run();
  }

  /** Marks a slot answered and reserves the next one with the same inputs. */
  private refill(tx: Transaction, row: SlotRow): string {
    tx.orm
      .update(s.learning_practice_slots)
      .set({ status: 'answered' })
      .where(eq(s.learning_practice_slots.id, row.id))
      .run();
    tx.orm
      .delete(s.learning_practice_inputs)
      .where(eq(s.learning_practice_inputs.slot_id, row.id))
      .run();

    const last = required(
      tx.orm
        .select()
        .from(s.learning_practice_slots)
        .where(
          and(
            eq(s.learning_practice_slots.project_id, row.project_id),
            eq(s.learning_practice_slots.epoch, row.epoch)
          )
        )
        .orderBy(desc(s.learning_practice_slots.ordinal))
        .limit(1)
        .get()
    );

    return this.reserve(tx, row.project_id, row.epoch, last.ordinal + 1n, this.view(row).inputs);
  }

  private answerSlot(tx: Transaction, slotId: string) {
    const row = this.slot(tx, slotId);

    if (!row || row.attempt_id === null || row.version_id === null)
      return invalid('practice slot is not ready');

    const current = this.control(tx, row.project_id);

    if (
      row.status !== 'answered' &&
      (!current?.enabled || current.epoch !== row.epoch || row.status !== 'ready')
    )
      invalid('practice slot is inactive');

    return { ...row, attempt_id: row.attempt_id };
  }

  /** Commits a practice answer once; repeating the same answer returns the committed attempt. */
  answerPractice(
    tx: Transaction,
    slotId: string,
    answer: AnswerQuestionInput['answer']
  ): PracticeAnswer {
    const row = this.answerSlot(tx, slotId);
    const attempt = this.quizzes.attemptView(tx, row.attempt_id);
    const question = attempt.questions[0];

    if (!question) return invalid('invalid practice attempt');

    const session = { projectId: row.project_id, epoch: row.epoch, questionId: question.id };

    if (row.status === 'answered') {
      if (!sameAnswer(question.answer, answer))
        invalid('practice answer differs from the committed response');

      return { attempt, slotId: null, ...session };
    }

    if (attempt.status !== 'in_progress') invalid('invalid practice attempt');

    const result = this.quizzes.answerQuestion(
      tx,
      { attemptId: row.attempt_id, questionId: question.id, answer },
      row.id
    );

    return { attempt: result, slotId: this.refill(tx, row), ...session };
  }

  /** Requests another generation for a failed pending slot. */
  retryPractice(tx: Transaction, slotId: string): { slot: PracticeSlot; requested: boolean } {
    const row = this.slot(tx, slotId);

    if (!row || !this.pendingInSession(tx, row)) return invalid('practice slot is inactive');

    const scope = tx.orm
      .select()
      .from(s.material_generation_scopes)
      .where(eq(s.material_generation_scopes.id, row.epoch))
      .get();

    if (scope && (!scope.enabled || scope.project_id !== row.project_id))
      invalid('practice generation scope is closed');

    const failure = this.failureKind(tx, row);

    if (!failure) {
      if (row.generation_attempt > 0n) return { slot: this.view(row, null), requested: false };

      invalid('practice slot has not failed');
    }

    if (!row.failure_kind)
      tx.orm
        .update(s.learning_practice_slots)
        .set({ failure_kind: failure })
        .where(eq(s.learning_practice_slots.id, row.id))
        .run();

    const updated = required(
      tx.orm
        .update(s.learning_practice_slots)
        .set({ generation_attempt: row.generation_attempt + 1n, failure_kind: null })
        .where(eq(s.learning_practice_slots.id, row.id))
        .returning()
        .get()
    );

    return { slot: this.view(updated, null), requested: true };
  }

  /** Records the failure of a slot's current generation attempt while its session runs. */
  failPractice(
    tx: Transaction,
    input: { slotId: string; projectId: ProjectId; generationEventId: string; errorKind: ErrorKind }
  ): boolean {
    const row = this.slot(tx, input.slotId);

    if (
      !row ||
      row.project_id !== input.projectId ||
      row.status !== 'pending' ||
      generationEventId(row) !== input.generationEventId
    )
      return false;

    const current = this.control(tx, row.project_id);

    if (!current?.enabled || current.epoch !== row.epoch) return false;

    tx.orm
      .update(s.learning_practice_slots)
      .set({ failure_kind: input.errorKind })
      .where(eq(s.learning_practice_slots.id, row.id))
      .run();

    return true;
  }

  private assertPublicationIntent(tx: Transaction, row: SlotRow) {
    const request = tx.orm
      .select()
      .from(s.material_generation_requests)
      .where(eq(s.material_generation_requests.id, row.id))
      .get();

    if (!request || request.project_id !== row.project_id)
      return invalid('invalid practice generation intent');

    const intent = parseStored(materialGenerationPayloadSchema, request.payload);
    const captured = this.view(row).inputs;

    if (
      intent.kind !== 'quiz' ||
      intent.scopeId !== row.epoch ||
      intent.questionSpec?.count !== 1 ||
      intent.questionSpec.kind !== row.kind ||
      intent.inputs.length !== captured.length ||
      intent.inputs.some(
        (input, i) => contentInputKey(input) !== contentInputKey(required(captured[i]))
      )
    )
      invalid('invalid practice generation intent');
  }

  /** Starts the attempt of a slot's published question; only the exact requested kind is accepted. */
  publishPractice(
    tx: Transaction,
    slotId: string,
    versionId: MaterialVersionId,
    feedbackTiming: QuizSettings['feedbackTiming']
  ): QuizAttempt | null {
    const row = this.slot(tx, slotId);

    if (!row) return null;

    if (row.version_id !== null) {
      if (row.version_id !== versionId || row.attempt_id === null)
        return invalid('practice publication conflict');

      return this.quizzes.attemptView(tx, row.attempt_id);
    }

    if (!this.activeSlot(tx, slotId)) return null;

    const version = tx.orm
      .select()
      .from(s.material_versions)
      .where(
        and(
          eq(s.material_versions.id, versionId),
          inArray(
            s.material_versions.material_id,
            tx.orm
              .select({ id: s.project_materials.material_id })
              .from(s.project_materials)
              .where(eq(s.project_materials.project_id, row.project_id))
          ),
          eq(s.material_versions.kind, 'quiz'),
          eq(s.material_versions.status, 'published'),
          eq(s.material_versions.generation_request_id, slotId)
        )
      )
      .get();

    this.assertPublicationIntent(tx, row);

    const questions = tx.orm
      .select()
      .from(s.material_quiz_questions)
      .where(eq(s.material_quiz_questions.version_id, versionId))
      .all();

    if (!version || !validPracticeQuestion(row.kind, questions))
      invalid('invalid practice quiz publication');

    const attempt = this.quizzes.startQuiz(tx, {
      versionId,
      configuration: { ...defaultQuizSettings, feedbackTiming }
    });

    tx.orm
      .update(s.learning_practice_slots)
      .set({ status: 'ready', version_id: versionId, attempt_id: attempt.id })
      .where(eq(s.learning_practice_slots.id, slotId))
      .run();

    return attempt;
  }

  /** Decodes every slot's captured inputs. */
  validateSlots(tx: Transaction): void {
    for (const row of tx.orm.select().from(s.learning_practice_slots).all())
      parseStored(storedInputsSchema, row.inputs);
  }
}

function terminalFailure(status: string): ErrorKind | null {
  if (status === 'cancelled') return 'cancelled';

  return status === 'failed' || status === 'compensation_failed' ? 'internal' : null;
}
