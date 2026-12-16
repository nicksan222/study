import { Injectable } from '@nestjs/common';
import { defaultQuizSettings, materialGenerationPayloadSchema } from '@study/server/api';
import type { QuizSettings } from '@study/server/api';
import { z } from 'zod';

import type { Transaction } from '#core/database/database.service';
import { contentInputColumns } from '#core/database/exact-content-input';
import { and, desc, eq, inArray, sql } from '#core/database/index';
import * as s from '#core/database/index';
import { parseStored, stringify } from '#core/workflows/schema-json.service';

import type { ErrorKind } from '../../api/errors.ts';
import type { MaterialVersionId, ProjectId } from '../../api/ids.ts';
import { contentInputKey, contentInputSchema } from '../../api/inputs.ts';
import type { ContentInput } from '../../api/inputs.ts';
import type { AnswerQuestionInput } from '../dto/quiz-inputs.dto.ts';
import type { Practice, PracticeSlot } from '../entities/practice.entity.ts';
import type { QuizAttempt, QuizAttemptInProgress } from '../entities/quiz-attempt.entity.ts';
import { LearningRepository, invalid } from '../quizzes/learning.repository.ts';
import { learningRow } from '../support/learning-row.ts';
import type { QuestionRow, SlotRow, PracticeAnswer } from './practice.repository.types.ts';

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

  private async slot(tx: Transaction, slotId: string) {
    return tx.orm
      .select()
      .from(s.learning_practice_slots)
      .where(eq(s.learning_practice_slots.id, slotId))
      .get();
  }

  async control(tx: Transaction, projectId: ProjectId) {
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
  private async failureKind(tx: Transaction, row: SlotRow): Promise<ErrorKind | null> {
    if (row.status !== 'pending') return null;

    if (row.failure_kind) return row.failure_kind;

    const eventId = generationEventId(row);
    const execution = await this.executionStatus(tx)
      .where(
        and(
          eq(s.workflowReceipts.eventId, eventId),
          eq(s.workflowReceipts.subscription, 'materials/generation')
        )
      )
      .get();

    if (execution) return terminalFailure(execution.status);

    // A committed generation event is durable work even before it is delivered.
    const queued = await tx.orm
      .select({ id: s.workflowEvents.eventId })
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.eventId, eventId))
      .get();

    if (queued) return null;

    const preparation = await this.executionStatus(tx)
      .innerJoin(s.workflowEvents, eq(s.workflowEvents.eventId, s.workflowReceipts.eventId))
      .where(
        and(
          eq(s.workflowReceipts.subscription, 'learning/practice-slot'),
          eq(s.workflowEvents.correlationId, row.id),
          sql`json_extract(${s.workflowEvents.payload}, '$.generationAttempt') = ${row.generation_attempt}`
        )
      )
      .orderBy(desc(s.workflowEvents.createdAt), desc(s.workflowEvents.eventId))
      .limit(1)
      .get();

    return preparation ? terminalFailure(preparation.status) : null;
  }

  async practice(tx: Transaction, projectId: ProjectId): Promise<Practice> {
    const current = await this.control(tx, projectId);
    const rows = current
      ? await tx.orm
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
      slots: await Array.fromAsync(rows, async (row) =>
        this.view(row, await this.failureKind(tx, row))
      )
    };
  }

  /** A pending slot of the running practice session, or null. */
  async activeSlot(tx: Transaction, slotId: string): Promise<PracticeSlot | null> {
    const row = await this.slot(tx, slotId);

    if (!row) return null;

    return (await this.pendingInSession(tx, row))
      ? this.view(row, await this.failureKind(tx, row))
      : null;
  }

  private async pendingInSession(tx: Transaction, row: SlotRow): Promise<boolean> {
    const current = await this.control(tx, row.project_id);

    return Boolean(current?.enabled && current.epoch === row.epoch && row.status === 'pending');
  }

  private async reserve(
    tx: Transaction,
    projectId: ProjectId,
    epoch: string,
    ordinal: bigint,
    inputs: readonly ContentInput[]
  ): Promise<string> {
    const id = crypto.randomUUID();

    await tx.orm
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
      await tx.orm
        .insert(s.learning_practice_inputs)
        .values({ slot_id: id, position: BigInt(position), ...contentInputColumns(input) })
        .run();

    return id;
  }

  /** Opens a practice session with two reserved slots; a running session is left unchanged. */
  async startPractice(
    tx: Transaction,
    projectId: ProjectId,
    inputs: readonly ContentInput[]
  ): Promise<string[]> {
    if ((await this.control(tx, projectId))?.enabled) return [];

    if (
      !inputs.length ||
      inputs.length > 20 ||
      new Set(inputs.map(contentInputKey)).size !== inputs.length
    )
      invalid('invalid practice inputs');

    const epoch = crypto.randomUUID();

    await tx.orm
      .insert(s.learning_practice_controls)
      .values({ project_id: projectId, epoch, enabled: true })
      .onConflictDoUpdate({
        target: s.learning_practice_controls.project_id,
        set: { epoch, enabled: true }
      })
      .run();

    return [
      await this.reserve(tx, projectId, epoch, 0n, inputs),
      await this.reserve(tx, projectId, epoch, 1n, inputs)
    ];
  }

  /** Closes a practice session and cancels its open slots. */
  async stopPractice(tx: Transaction, projectId: ProjectId, epoch: string): Promise<void> {
    const session = and(
      eq(s.learning_practice_slots.project_id, projectId),
      eq(s.learning_practice_slots.epoch, epoch)
    );

    await tx.orm
      .update(s.learning_practice_controls)
      .set({ enabled: false })
      .where(
        and(
          eq(s.learning_practice_controls.project_id, projectId),
          eq(s.learning_practice_controls.epoch, epoch)
        )
      )
      .run();
    await tx.orm
      .update(s.learning_practice_slots)
      .set({ status: 'cancelled' })
      .where(and(session, inArray(s.learning_practice_slots.status, ['pending', 'ready'])))
      .run();
    await tx.orm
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
  private async refill(tx: Transaction, row: SlotRow): Promise<string> {
    await tx.orm
      .update(s.learning_practice_slots)
      .set({ status: 'answered' })
      .where(eq(s.learning_practice_slots.id, row.id))
      .run();
    await tx.orm
      .delete(s.learning_practice_inputs)
      .where(eq(s.learning_practice_inputs.slot_id, row.id))
      .run();

    const last = learningRow.of(
      await tx.orm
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

  private async answerSlot(tx: Transaction, slotId: string) {
    const row = await this.slot(tx, slotId);

    if (!row || row.attempt_id === null || row.version_id === null)
      return invalid('practice slot is not ready');

    const current = await this.control(tx, row.project_id);

    if (
      row.status !== 'answered' &&
      (!current?.enabled || current.epoch !== row.epoch || row.status !== 'ready')
    )
      invalid('practice slot is inactive');

    return { ...row, attempt_id: row.attempt_id };
  }

  /** Commits a practice answer once; repeating the same answer returns the committed attempt. */
  async answerPractice(
    tx: Transaction,
    slotId: string,
    answer: AnswerQuestionInput['answer']
  ): Promise<PracticeAnswer> {
    const row = await this.answerSlot(tx, slotId);
    const attempt = await this.quizzes.attemptView(tx, row.attempt_id);
    const question = attempt.questions[0];

    if (!question) return invalid('invalid practice attempt');

    const session = { projectId: row.project_id, epoch: row.epoch, questionId: question.id };

    if (row.status === 'answered') {
      if (!sameAnswer(question.answer, answer))
        invalid('practice answer differs from the committed response');

      return { attempt, slotId: null, ...session };
    }

    if (attempt.status !== 'in_progress') invalid('invalid practice attempt');

    const result = await this.quizzes.answerQuestion(
      tx,
      { attemptId: row.attempt_id, questionId: question.id, answer },
      row.id
    );

    return { attempt: result, slotId: await this.refill(tx, row), ...session };
  }

  /** Requests another generation for a failed pending slot. */
  async retryPractice(
    tx: Transaction,
    slotId: string
  ): Promise<{ slot: PracticeSlot; requested: boolean }> {
    const row = await this.slot(tx, slotId);

    if (!row || !(await this.pendingInSession(tx, row)))
      return invalid('practice slot is inactive');

    const scope = await tx.orm
      .select()
      .from(s.material_generation_scopes)
      .where(eq(s.material_generation_scopes.id, row.epoch))
      .get();

    if (scope && (!scope.enabled || scope.project_id !== row.project_id))
      invalid('practice generation scope is closed');

    const failure = await this.failureKind(tx, row);

    if (!failure) {
      if (row.generation_attempt > 0n) return { slot: this.view(row, null), requested: false };

      invalid('practice slot has not failed');
    }

    if (!row.failure_kind)
      await tx.orm
        .update(s.learning_practice_slots)
        .set({ failure_kind: failure })
        .where(eq(s.learning_practice_slots.id, row.id))
        .run();

    const updated = learningRow.of(
      await tx.orm
        .update(s.learning_practice_slots)
        .set({ generation_attempt: row.generation_attempt + 1n, failure_kind: null })
        .where(eq(s.learning_practice_slots.id, row.id))
        .returning()
        .get()
    );

    return { slot: this.view(updated, null), requested: true };
  }

  /** Records the failure of a slot's current generation attempt while its session runs. */
  async failPractice(
    tx: Transaction,
    input: { slotId: string; projectId: ProjectId; generationEventId: string; errorKind: ErrorKind }
  ): Promise<boolean> {
    const row = await this.slot(tx, input.slotId);

    if (
      !row ||
      row.project_id !== input.projectId ||
      row.status !== 'pending' ||
      generationEventId(row) !== input.generationEventId
    )
      return false;

    const current = await this.control(tx, row.project_id);

    if (!current?.enabled || current.epoch !== row.epoch) return false;

    await tx.orm
      .update(s.learning_practice_slots)
      .set({ failure_kind: input.errorKind })
      .where(eq(s.learning_practice_slots.id, row.id))
      .run();

    return true;
  }

  private async assertPublicationIntent(tx: Transaction, row: SlotRow) {
    const request = await tx.orm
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
        (input, i) => contentInputKey(input) !== contentInputKey(learningRow.of(captured[i]))
      )
    )
      invalid('invalid practice generation intent');
  }

  /** Starts the attempt of a slot's published question; only the exact requested kind is accepted. */
  async publishPractice(
    tx: Transaction,
    slotId: string,
    versionId: MaterialVersionId,
    feedbackTiming: QuizSettings['feedbackTiming']
  ): Promise<QuizAttempt | null> {
    const row = await this.slot(tx, slotId);

    if (!row) return null;

    if (row.version_id !== null) {
      if (row.version_id !== versionId || row.attempt_id === null)
        return invalid('practice publication conflict');

      return this.quizzes.attemptView(tx, row.attempt_id);
    }

    if (!(await this.activeSlot(tx, slotId))) return null;

    const version = await tx.orm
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

    await this.assertPublicationIntent(tx, row);

    const questions = await tx.orm
      .select()
      .from(s.material_quiz_questions)
      .where(eq(s.material_quiz_questions.version_id, versionId))
      .all();

    if (!version || !validPracticeQuestion(row.kind, questions))
      invalid('invalid practice quiz publication');

    const attempt = await this.quizzes.startQuiz(tx, {
      versionId,
      configuration: { ...defaultQuizSettings, feedbackTiming }
    });

    await tx.orm
      .update(s.learning_practice_slots)
      .set({ status: 'ready', version_id: versionId, attempt_id: attempt.id })
      .where(eq(s.learning_practice_slots.id, slotId))
      .run();

    return attempt;
  }

  /** Decodes every slot's captured inputs. */
  async validateSlots(tx: Transaction): Promise<void> {
    for (const row of await tx.orm.select().from(s.learning_practice_slots).all())
      parseStored(storedInputsSchema, row.inputs);
  }
}

function terminalFailure(status: string): ErrorKind | null {
  if (status === 'cancelled') return 'cancelled';

  return status === 'failed' || status === 'compensation_failed' ? 'internal' : null;
}
