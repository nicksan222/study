import { Injectable } from '@nestjs/common';
import {
  contentInputKey,
  contentInputSchema,
  defaultQuizSettings,
  isTextQuestionKind,
  matchingAssociationsSchema,
  materialGenerationPayloadSchema,
  orderingAnswerJsonSchema,
  StudyError
} from '@study/contracts';
import type {
  AnswerQuestionInput,
  AttemptsInput,
  AttemptsPage,
  ContentInput,
  DueCardsInput,
  DueCardsPage,
  ErrorKind,
  GradingSnapshot,
  LearningRating,
  MatchingDefinitionId,
  MaterialCardId,
  MaterialId,
  MaterialProgress,
  MaterialVersionId,
  Practice,
  PracticeSlot,
  ProjectId,
  PublishGradeInput,
  QuizAnswerSubmitted,
  QuizAttempt,
  QuizAttemptCompleted,
  QuizAttemptCompletedQuestion,
  QuizAttemptId,
  QuizAttemptInProgress,
  QuizChoiceId,
  QuizOrderingItemId,
  QuizQuestionId,
  QuizSettings,
  ReviewedCard,
  ReviewHistoryInput,
  ReviewHistoryPage,
  StartQuizInput,
  StudySummary
} from '@study/contracts';
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, or, sql } from '@study/db';
import * as s from '@study/db';
import { z } from 'zod';

import { Clock } from '../core/clock/clock.service.ts';
import { contentInputColumns } from '../core/database/content-input.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { impactToken } from '../core/database/impact-token.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { ReviewSchedulerService } from '../core/scheduling/review-scheduler.service.ts';
import type { Memory } from '../core/scheduling/review-scheduler.service.ts';
import { parseStored, stringify } from '../core/workflows/schema-json.service.ts';

type QuestionRow = typeof s.material_quiz_questions.$inferSelect;

type ResponseRow = typeof s.material_quiz_responses.$inferSelect;

type ChoiceRow = typeof s.material_quiz_choices.$inferSelect;

type SlotRow = typeof s.learning_practice_slots.$inferSelect;

type MatchingPairs = NonNullable<QuestionRow['matching_pairs']>;

type MatchingAssociations = z.infer<typeof matchingAssociationsSchema>;

type SnapshotQuestion = QuestionRow & { matching_order: MatchingDefinitionId[] | null };

type InProgressQuestion = QuizAttemptInProgress['questions'][number];

type SubmittedAnswer = Pick<QuizAnswerSubmitted, 'attemptId' | 'questionId' | 'answerHash'>;

/** The cards a review session offers, in one collection or one material. */
interface Eligibility {
  readonly projectId?: ProjectId;
  readonly materialId?: MaterialId;
  readonly before?: bigint;
  readonly newCardsPerDay: number;
}

/** A committed practice answer, with the slot reserved to replace it when it was new. */
export interface PracticeAnswer {
  readonly attempt: QuizAttempt;
  readonly slotId: string | null;
  readonly projectId: ProjectId;
  readonly epoch: string;
  readonly questionId: QuizQuestionId;
}

/** What learning history an exact set of material versions owns. */
export interface MaterialHistory {
  readonly token: string;
  readonly requestIds: readonly string[];
}

const scheduleStates = { new: 0, learning: 1, review: 2, relearning: 3 } as const;

const scheduleStateNames = ['new', 'learning', 'review', 'relearning'] as const;

const storedInputsSchema = z.array(contentInputSchema);

/** Unscheduled cards use a stable zero due value for pagination. */
const dueAt = sql<bigint>`coalesce(${s.material_card_schedules.due}, 0)`.mapWith(
  s.material_card_schedules.due
);

function invalid(message: string): never {
  throw new StudyError('invalid_input', message);
}

function staleGrade(): never {
  throw new StudyError('invalid_input', 'stale quiz grade');
}

function required<T>(row: T | undefined): T {
  if (row === undefined) throw new StudyError('internal', 'expected row is missing');

  return row;
}

function cursorPage<T, C>(rows: readonly T[], limit: number, cursor: (row: T) => C) {
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? cursor(required(rows[limit - 1])) : null
  };
}

function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items];

  for (let i = result.length - 1; i > 0; i--) {
    const range = i + 1;
    const limit = Math.floor(0x1_0000_0000 / range) * range;
    const random = new Uint32Array(1);

    do crypto.getRandomValues(random);
    while (required(random[0]) >= limit);

    const j = required(random[0]) % range;

    [result[i], result[j]] = [required(result[j]), required(result[i])];
  }

  return result;
}

function encodeAssociations(associations: MatchingAssociations): string {
  return JSON.stringify(associations);
}

function decodeAssociations(text: string | null): MatchingAssociations {
  return matchingAssociationsSchema.parse(JSON.parse(text ?? 'null'));
}

/** Require a question-owned bijection and award equal credit to each correct pair. */
function matchingScore(pairs: MatchingPairs, associations: MatchingAssociations): number {
  if (
    associations.length !== pairs.length ||
    new Set(associations.map((a) => a.termId)).size !== pairs.length ||
    new Set(associations.map((a) => a.definitionId)).size !== pairs.length ||
    associations.some(
      (a) =>
        !pairs.some((p) => p.termId === a.termId) ||
        !pairs.some((p) => p.definitionId === a.definitionId)
    )
  )
    invalid('matching response must be a complete permutation of this question');

  return (
    pairs.filter((p) =>
      associations.some((a) => a.termId === p.termId && a.definitionId === p.definitionId)
    ).length / pairs.length
  );
}

/** Expose terms and shuffled definitions separately, withholding their canonical associations. */
function matchingView(pairs: MatchingPairs, order: MatchingDefinitionId[], answer: string | null) {
  return {
    kind: 'matching' as const,
    terms: pairs.map((p) => ({ id: p.termId, text: p.term })),
    definitions: order.map((id) => {
      const pair = pairs.find((p) => p.definitionId === id);

      if (!pair) return invalid('invalid matching attempt snapshot');

      return { id, text: pair.definition };
    }),
    answer:
      answer === null
        ? null
        : { type: 'matching' as const, associations: decodeAssociations(answer) }
  };
}

/** Distinguishes unanswered responses from pending and settled grades. */
function matchingQuestionView(question: SnapshotQuestion, response: ResponseRow | undefined) {
  return matchingView(
    required(question.matching_pairs ?? undefined),
    question.matching_order ?? [],
    response?.answer ?? null
  );
}

function scoredMatchingPairs(
  pairs: QuestionRow['matching_pairs'],
  answer: Extract<InProgressQuestion, { kind: 'matching' }>['answer']
) {
  return (pairs ?? []).map((pair) => ({
    termId: pair.termId,
    definitionId: pair.definitionId,
    score: answer?.associations.some(
      (association) =>
        association.termId === pair.termId && association.definitionId === pair.definitionId
    )
      ? 1
      : 0
  }));
}

function responseGrading(response: ResponseRow | undefined) {
  if (!response) return 'unanswered' as const;

  return response.score === null ? ('ungraded' as const) : ('graded' as const);
}

/** Map persisted question kinds to the single canonical response variant. */
function expectedAnswerKind(kind: QuestionRow['kind']) {
  if (kind === 'ordering' || kind === 'matching') return kind;

  return isTextQuestionKind(kind) ? 'open' : 'choice';
}

/** Compares a repeated practice answer with the committed one; choices are an unordered set. */
function sameAnswer(
  previous: InProgressQuestion['answer'],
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

/** All learning persistence: quiz attempts, card schedules, practice slots and their history. */
@Injectable()
export class LearningRepository {
  constructor(
    private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly reviews: ReviewSchedulerService
  ) {}

  // Quiz definitions and attempt snapshots

  private published(tx: Transaction, versionId: MaterialVersionId, kind: 'quiz' | 'flashcards') {
    const version = tx.orm
      .select()
      .from(s.material_versions)
      .where(
        and(
          eq(s.material_versions.id, versionId),
          eq(s.material_versions.kind, kind),
          eq(s.material_versions.status, 'published')
        )
      )
      .get();

    if (!version) throw new StudyError('not_found', 'published learning version missing');

    return version;
  }

  private attemptRow(tx: Transaction, attemptId: QuizAttemptId, writable = false) {
    const row = tx.orm
      .select()
      .from(s.material_quiz_attempts)
      .where(eq(s.material_quiz_attempts.id, attemptId))
      .get();

    if (!row) throw new StudyError('not_found', 'quiz attempt missing');

    if (writable && row.status !== 'in_progress') invalid('quiz attempt completed');

    return row;
  }

  private questions(tx: Transaction, versionId: MaterialVersionId) {
    return tx.orm
      .select()
      .from(s.material_quiz_questions)
      .where(eq(s.material_quiz_questions.version_id, versionId))
      .orderBy(asc(s.material_quiz_questions.position))
      .all();
  }

  /** The attempt's selection with its saved matching order; an attempt without one uses every question. */
  private attemptQuestions(tx: Transaction, attemptId: QuizAttemptId): SnapshotQuestion[] {
    const attempt = this.attemptRow(tx, attemptId);
    const selected = tx.orm
      .select({
        question: s.material_quiz_questions,
        position: s.material_quiz_attempt_questions.position,
        matching_order: s.material_quiz_attempt_questions.matching_order
      })
      .from(s.material_quiz_attempt_questions)
      .innerJoin(
        s.material_quiz_questions,
        eq(s.material_quiz_questions.id, s.material_quiz_attempt_questions.question_id)
      )
      .where(eq(s.material_quiz_attempt_questions.attempt_id, attemptId))
      .orderBy(asc(s.material_quiz_attempt_questions.position))
      .all();

    return selected.length
      ? selected.map(({ question, position, matching_order }) => ({
          ...question,
          position,
          matching_order
        }))
      : this.questions(tx, attempt.version_id).map((question) => ({
          ...question,
          matching_order: null
        }));
  }

  private choices(tx: Transaction, questionId: QuizQuestionId) {
    return tx.orm
      .select()
      .from(s.material_quiz_choices)
      .where(eq(s.material_quiz_choices.question_id, questionId))
      .orderBy(asc(s.material_quiz_choices.position))
      .all();
  }

  private choiceScore(tx: Transaction, question: QuestionRow, selected: readonly QuizChoiceId[]) {
    if (
      !selected.length ||
      ((question.kind === 'single_choice' || question.kind === 'true_false') &&
        selected.length !== 1) ||
      new Set(selected).size !== selected.length
    )
      invalid('invalid choice cardinality');

    const options = this.choices(tx, question.id);

    if (selected.some((id) => !options.some((c) => c.id === id)))
      invalid('choice does not belong to question');

    const correct = options.filter((c) => c.is_correct).map((c) => c.id);

    return correct.length === selected.length && correct.every((id) => selected.includes(id))
      ? 1
      : 0;
  }

  /** The private canonical sequence, for validation and completed results. */
  private orderingItems(tx: Transaction, questionId: QuizQuestionId) {
    return tx.orm
      .select()
      .from(s.material_quiz_ordering_items)
      .where(eq(s.material_quiz_ordering_items.question_id, questionId))
      .orderBy(asc(s.material_quiz_ordering_items.position))
      .all();
  }

  /** One point only for a complete, valid permutation in canonical order. */
  private orderingScore(
    tx: Transaction,
    questionId: QuizQuestionId,
    selected: readonly QuizOrderingItemId[]
  ) {
    const correct = this.orderingItems(tx, questionId);

    if (
      selected.length !== correct.length ||
      new Set(selected).size !== selected.length ||
      selected.some((id) => !correct.some((item) => item.id === id))
    )
      invalid('invalid ordering permutation');

    return correct.every((item, index) => item.id === selected[index]) ? 1 : 0;
  }

  /** The stable ordering presentation, without the canonical sequence. */
  private orderingView(
    tx: Transaction,
    question: SnapshotQuestion,
    response: ResponseRow | undefined,
    attemptId: QuizAttemptId
  ) {
    const items = this.orderingItems(tx, question.id);
    const presentation = tx.orm
      .select()
      .from(s.material_quiz_attempt_ordering_items)
      .where(
        and(
          eq(s.material_quiz_attempt_ordering_items.attempt_id, attemptId),
          eq(s.material_quiz_attempt_ordering_items.question_id, question.id)
        )
      )
      .orderBy(asc(s.material_quiz_attempt_ordering_items.position))
      .all();

    return {
      id: question.id,
      position: question.position,
      prompt: question.prompt,
      kind: 'ordering' as const,
      items: presentation.map((entry) => {
        const item = required(items.find((candidate) => candidate.id === entry.item_id));

        return { id: item.id, text: item.text };
      }),
      answer: response ? orderingAnswerJsonSchema.parse(response.answer) : null
    };
  }

  private choicesByQuestion(
    tx: Transaction,
    attemptId: QuizAttemptId,
    versionId: MaterialVersionId
  ) {
    const all = tx.orm
      .select({ choice: s.material_quiz_choices })
      .from(s.material_quiz_choices)
      .innerJoin(
        s.material_quiz_questions,
        eq(s.material_quiz_questions.id, s.material_quiz_choices.question_id)
      )
      .where(eq(s.material_quiz_questions.version_id, versionId))
      .orderBy(asc(s.material_quiz_choices.position))
      .all();
    const positions = new Map(
      tx.orm
        .select()
        .from(s.material_quiz_attempt_choices)
        .where(eq(s.material_quiz_attempt_choices.attempt_id, attemptId))
        .all()
        .map((choice) => [choice.choice_id, choice.position])
    );
    const byQuestion = new Map<QuizQuestionId, ChoiceRow[]>();

    for (const { choice } of all) {
      const presented = { ...choice, position: positions.get(choice.id) ?? choice.position };
      const options = byQuestion.get(choice.question_id);

      if (options) options.push(presented);
      else byQuestion.set(choice.question_id, [presented]);
    }

    for (const options of byQuestion.values())
      options.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));

    return byQuestion;
  }

  /** Restores presentation and learner responses; canonical answers stay private until completion. */
  attemptView(tx: Transaction, attemptId: QuizAttemptId): QuizAttempt {
    const attempt = this.attemptRow(tx, attemptId);
    const version = this.published(tx, attempt.version_id, 'quiz');
    const responses = tx.orm
      .select()
      .from(s.material_quiz_responses)
      .where(eq(s.material_quiz_responses.attempt_id, attemptId))
      .all();
    const selections = tx.orm
      .select()
      .from(s.material_quiz_selections)
      .where(eq(s.material_quiz_selections.attempt_id, attemptId))
      .all();
    const snapshot = this.attemptQuestions(tx, attempt.id);
    const questionById = new Map(snapshot.map((q) => [q.id, q]));
    const responseByQuestion = new Map(responses.map((r) => [r.question_id, r]));
    const selectedByQuestion = new Map<QuizQuestionId, QuizChoiceId[]>();

    for (const selection of selections) {
      const selected = selectedByQuestion.get(selection.question_id);

      if (selected) selected.push(selection.choice_id);
      else selectedByQuestion.set(selection.question_id, [selection.choice_id]);
    }

    const choicesByQuestion = this.choicesByQuestion(tx, attemptId, attempt.version_id);
    const items: InProgressQuestion[] = snapshot.map((q) => {
      const response = responseByQuestion.get(q.id);
      const base = { id: q.id, position: q.position, prompt: q.prompt };

      if (q.kind === 'ordering') return this.orderingView(tx, q, response, attemptId);

      if (q.kind === 'matching') return { ...base, ...matchingQuestionView(q, response) };

      if (isTextQuestionKind(q.kind))
        return {
          ...base,
          kind: q.kind,
          answer: response ? { type: 'open' as const, answer: response.answer ?? '' } : null
        };

      return {
        ...base,
        kind: q.kind,
        answer: response
          ? { type: 'choice' as const, choiceIds: selectedByQuestion.get(q.id) ?? [] }
          : null,
        choices: (choicesByQuestion.get(q.id) ?? []).map((c) => ({
          id: c.id,
          position: c.position,
          text: c.text
        }))
      };
    });
    const practice = tx.orm
      .select({ id: s.learning_practice_slots.id })
      .from(s.learning_practice_slots)
      .where(eq(s.learning_practice_slots.attempt_id, attempt.id))
      .get();
    const base = {
      ...(practice ? { practiceSlotId: practice.id } : {}),
      id: attempt.id,
      versionId: attempt.version_id,
      materialId: version.material_id,
      startedAt: attempt.started_at
    };
    const references = new Map(
      tx.orm
        .select({
          questionId: s.material_quiz_open_answers.question_id,
          referenceAnswer: s.material_quiz_open_answers.reference_answer
        })
        .from(s.material_quiz_open_answers)
        .innerJoin(
          s.material_quiz_questions,
          eq(s.material_quiz_questions.id, s.material_quiz_open_answers.question_id)
        )
        .where(eq(s.material_quiz_questions.version_id, attempt.version_id))
        .all()
        .map((a) => [a.questionId, a.referenceAnswer])
    );
    const results: QuizAttemptCompletedQuestion[] = items.map((item) => {
      const response = responseByQuestion.get(item.id);
      const question = required(questionById.get(item.id));
      const result = {
        explanation: question.explanation,
        score: response?.score ?? null,
        feedback: response?.feedback ?? null,
        grading: responseGrading(response)
      };

      if (item.kind === 'ordering')
        return {
          ...item,
          ...result,
          correctItemIds: this.orderingItems(tx, item.id).map((entry) => entry.id)
        };

      if (item.kind === 'matching')
        return {
          ...item,
          ...result,
          pairs: scoredMatchingPairs(question.matching_pairs, item.answer)
        };

      if (!('choices' in item))
        return { ...item, ...result, referenceAnswer: references.get(item.id) ?? null };

      return {
        ...item,
        ...result,
        choices: (choicesByQuestion.get(item.id) ?? []).map((c) => ({
          id: c.id,
          position: c.position,
          text: c.text,
          isCorrect: c.is_correct
        }))
      };
    });

    if (attempt.status === 'in_progress')
      return {
        ...base,
        status: 'in_progress',
        feedbackTiming: attempt.feedback_timing,
        questions: items,
        results:
          attempt.feedback_timing === 'immediate' ? results.filter((r) => r.answer !== null) : []
      };

    const graded = results.filter((q) => q.score !== null);
    const earned = graded.reduce((sum, q) => sum + (q.score ?? 0), 0);
    const complete = graded.length === results.length;

    return {
      ...base,
      status: 'completed',
      finishedAt: required(attempt.finished_at ?? undefined),
      questions: results,
      scoring: {
        complete,
        gradedCount: graded.length,
        questionCount: results.length,
        earned,
        score: complete && results.length > 0 ? earned / results.length : null
      }
    };
  }

  // Quiz attempts

  private selectQuestions(tx: Transaction, input: StartQuizInput) {
    const configuration = input.configuration;
    let selected = this.questions(tx, input.versionId).filter(
      (question) =>
        !configuration ||
        configuration.questionKind === 'all' ||
        (configuration.questionKind === 'choice'
          ? question.kind === 'single_choice' || question.kind === 'multiple_choice'
          : question.kind === configuration.questionKind)
    );

    if (configuration?.questionOrder === 'shuffle') selected = shuffled(selected);

    if (configuration) selected = selected.slice(0, configuration.questionCount);

    return selected;
  }

  /** Captures the configured question selection and its presentation. */
  startQuiz(tx: Transaction, input: StartQuizInput): QuizAttemptInProgress {
    this.published(tx, input.versionId, 'quiz');

    const configuration = input.configuration;
    const selected = this.selectQuestions(tx, input);

    if (!selected.length) invalid('empty quiz selection');

    const row = required(
      tx.orm
        .insert(s.material_quiz_attempts)
        .values({
          version_id: input.versionId,
          status: 'in_progress',
          feedback_timing: configuration?.feedbackTiming ?? 'end',
          started_at: this.clock.unixSeconds()
        })
        .returning()
        .get()
    );

    tx.orm
      .insert(s.material_quiz_attempt_questions)
      .values(
        selected.map((question, position) => ({
          attempt_id: row.id,
          version_id: input.versionId,
          question_id: question.id,
          position: BigInt(position),
          matching_order:
            question.kind === 'matching'
              ? shuffled((question.matching_pairs ?? []).map((p) => p.definitionId))
              : null
        }))
      )
      .run();

    for (const question of selected) {
      if (question.kind === 'ordering') {
        const items = tx.orm
          .select()
          .from(s.material_quiz_ordering_items)
          .where(eq(s.material_quiz_ordering_items.question_id, question.id))
          .all();

        tx.orm
          .insert(s.material_quiz_attempt_ordering_items)
          .values(
            shuffled(items).map((item, position) => ({
              attempt_id: row.id,
              question_id: question.id,
              item_id: item.id,
              position: BigInt(position)
            }))
          )
          .run();
      }

      const options = this.choices(tx, question.id);
      const ordered = configuration?.shuffleChoices ? shuffled(options) : options;

      if (ordered.length)
        tx.orm
          .insert(s.material_quiz_attempt_choices)
          .values(
            ordered.map((choice, position) => ({
              attempt_id: row.id,
              question_id: question.id,
              choice_id: choice.id,
              position: BigInt(position)
            }))
          )
          .run();
    }

    const result = this.attemptView(tx, row.id);

    if (result.status !== 'in_progress') invalid('quiz attempt initialization failed');

    return result;
  }

  private scoredAnswer(tx: Transaction, q: QuestionRow, answer: AnswerQuestionInput['answer']) {
    if (answer.type === 'ordering') {
      // Scoring validates the permutation before the answer is encoded.
      const score = this.orderingScore(tx, q.id, answer.itemIds);

      return { answer: z.encode(orderingAnswerJsonSchema, answer), score };
    }

    if (answer.type === 'matching')
      return {
        answer: encodeAssociations(answer.associations),
        score: matchingScore(q.matching_pairs ?? [], answer.associations)
      };

    if (answer.type === 'open') return { answer: answer.answer, score: null };

    return { answer: null, score: this.choiceScore(tx, q, answer.choiceIds) };
  }

  /** Records a typed response; a practice attempt is answered only through its ready slot. */
  answerQuestion(
    tx: Transaction,
    input: AnswerQuestionInput,
    practiceSlotId?: string
  ): QuizAttemptInProgress {
    const practice = tx.orm
      .select({ id: s.learning_practice_slots.id, status: s.learning_practice_slots.status })
      .from(s.learning_practice_slots)
      .where(eq(s.learning_practice_slots.attempt_id, input.attemptId))
      .get();

    if (practice && (practice.id !== practiceSlotId || practice.status !== 'ready'))
      invalid('practice attempts must be answered through their practice slot');

    const attempt = this.attemptRow(tx, input.attemptId, true);
    const q = this.attemptQuestions(tx, attempt.id).find(
      (question) => question.id === input.questionId
    );

    if (!q) return invalid('question does not belong to attempt selection');

    if (input.answer.type !== expectedAnswerKind(q.kind)) invalid('wrong answer kind');

    tx.orm
      .delete(s.material_quiz_selections)
      .where(
        and(
          eq(s.material_quiz_selections.attempt_id, attempt.id),
          eq(s.material_quiz_selections.question_id, q.id)
        )
      )
      .run();

    const values = {
      attempt_id: attempt.id,
      version_id: attempt.version_id,
      question_id: q.id,
      question_kind: q.kind,
      ...this.scoredAnswer(tx, q, input.answer),
      feedback: null
    };

    tx.orm
      .insert(s.material_quiz_responses)
      .values(values)
      .onConflictDoUpdate({
        target: [s.material_quiz_responses.attempt_id, s.material_quiz_responses.question_id],
        set: values
      })
      .run();

    if (input.answer.type === 'choice')
      tx.orm
        .insert(s.material_quiz_selections)
        .values(
          input.answer.choiceIds.map((choice_id) => ({
            attempt_id: attempt.id,
            question_id: q.id,
            choice_id
          }))
        )
        .run();

    const result = this.attemptView(tx, attempt.id);

    if (result.status !== 'in_progress') invalid('quiz attempt completed');

    return result;
  }

  /** Settles one committed response before the attempt completes. */
  private settleResponse(tx: Transaction, q: SnapshotQuestion, attemptId: QuizAttemptId) {
    const where = and(
      eq(s.material_quiz_responses.attempt_id, attemptId),
      eq(s.material_quiz_responses.question_id, q.id)
    );
    const response = tx.orm.select().from(s.material_quiz_responses).where(where).get();

    if (!response) return;

    const selected = tx.orm
      .select()
      .from(s.material_quiz_selections)
      .where(
        and(
          eq(s.material_quiz_selections.attempt_id, attemptId),
          eq(s.material_quiz_selections.question_id, q.id)
        )
      )
      .all();
    const settle = (score: number) =>
      tx.orm.update(s.material_quiz_responses).set({ score, feedback: null }).where(where).run();

    if (q.kind === 'ordering') {
      const answer = orderingAnswerJsonSchema.parse(response.answer);

      if (selected.length) invalid('malformed ordering response');

      settle(this.orderingScore(tx, q.id, answer.itemIds));
    } else if (q.kind === 'matching') {
      settle(matchingScore(q.matching_pairs ?? [], decodeAssociations(response.answer)));
    } else if (isTextQuestionKind(q.kind)) {
      if (!response.answer?.trim() || selected.length) invalid('malformed open response');
    } else {
      settle(
        this.choiceScore(
          tx,
          q,
          selected.map((c) => c.choice_id)
        )
      );
    }
  }

  /** Revalidates saved responses before publishing immutable completed results. */
  finishQuiz(tx: Transaction, attemptId: QuizAttemptId): QuizAttemptCompleted {
    const attempt = this.attemptRow(tx, attemptId, true);

    for (const q of this.attemptQuestions(tx, attempt.id)) this.settleResponse(tx, q, attempt.id);

    tx.orm
      .update(s.material_quiz_attempts)
      .set({ status: 'completed', finished_at: this.clock.unixSeconds() })
      .where(eq(s.material_quiz_attempts.id, attempt.id))
      .run();

    const result = this.attemptView(tx, attempt.id);

    if (result.status !== 'completed') invalid('quiz completion failed');

    return result;
  }

  attempts(tx: Transaction, input: AttemptsInput): AttemptsPage {
    const rows = tx.orm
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
          this.projectMaterialScope(tx, input.projectId),
          input.materialId ? eq(s.material_versions.material_id, input.materialId) : undefined,
          input.cursor ? lt(s.material_quiz_attempts.id, input.cursor) : undefined
        )
      )
      .orderBy(desc(s.material_quiz_attempts.id))
      .limit(input.limit + 1)
      .all()
      .map(({ attempt, materialId }) => ({
        attempt: {
          id: attempt.id,
          version_id: attempt.version_id,
          status: attempt.status,
          started_at: attempt.started_at,
          finished_at: attempt.finished_at
        },
        materialId
      }));

    return cursorPage(rows, input.limit, (row) => row.attempt.id);
  }

  // Grading

  /** The latest answer submission recorded for one attempt question. */
  private latestSubmission(
    tx: Transaction,
    attemptId: QuizAttemptId,
    questionId: QuizQuestionId
  ): QuizAnswerSubmitted | null {
    const latest = tx.orm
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
    const stored = latest ? this.outbox.decode(latest.payload) : null;

    return stored?.type === 'QuizAnswerSubmitted' ? stored : null;
  }

  /** The submitted text and its reference, while the submission is still the latest one. */
  gradingSnapshot(tx: Transaction, event: SubmittedAnswer, allowGraded = false): GradingSnapshot {
    const latest = this.latestSubmission(tx, event.attemptId, event.questionId);

    if (!latest || latest.answerHash !== event.answerHash) return staleGrade();

    const attempt = this.attemptRow(tx, event.attemptId);
    const version = this.published(tx, attempt.version_id, 'quiz');

    if (!this.attemptQuestions(tx, attempt.id).some((q) => q.id === event.questionId))
      return staleGrade();

    return {
      attemptId: attempt.id,
      versionId: version.id,
      materialId: version.material_id,
      ...this.gradingContent(tx, attempt.id, version, event, latest.eventId, allowGraded)
    };
  }

  private gradingContent(
    tx: Transaction,
    attemptId: QuizAttemptId,
    version: typeof s.material_versions.$inferSelect,
    event: SubmittedAnswer,
    submissionId: string,
    allowGraded: boolean
  ) {
    const row = tx.orm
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
          eq(s.material_quiz_responses.attempt_id, attemptId)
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
      (!allowGraded && row.response.score !== null) ||
      impactToken([row.response.answer, submissionId]) !== event.answerHash
    )
      return staleGrade();

    return {
      questionId: row.question.id,
      prompt: row.question.prompt,
      referenceAnswer: row.reference.reference_answer,
      learnerAnswer: row.response.answer
    };
  }

  /** Stores the grade of the latest submission; a settled grade is returned unchanged. */
  publishGrade(tx: Transaction, input: PublishGradeInput): QuizAttempt {
    const latest = this.latestSubmission(tx, input.attemptId, input.questionId);

    if (!latest || latest.answerHash !== input.expectedAnswerHash) return staleGrade();

    this.gradingSnapshot(tx, latest, true);

    const attempt = this.attemptRow(tx, input.attemptId);
    const where = and(
      eq(s.material_quiz_responses.attempt_id, attempt.id),
      eq(s.material_quiz_responses.question_id, input.questionId)
    );
    const response = tx.orm.select().from(s.material_quiz_responses).where(where).get();

    if (response && response.score !== null) return this.attemptView(tx, attempt.id);

    if (!response || !isTextQuestionKind(response.question_kind) || !response.answer?.trim())
      invalid('open response required');

    tx.orm
      .update(s.material_quiz_responses)
      .set({ score: input.score, feedback: input.feedback })
      .where(where)
      .run();

    return this.attemptView(tx, attempt.id);
  }

  // Flashcards

  private projectMaterialScope(tx: Transaction, projectId?: ProjectId) {
    if (projectId === undefined) return undefined;

    if (!tx.orm.select().from(s.projects).where(eq(s.projects.id, projectId)).get())
      throw new StudyError('not_found', 'Collection scope is unavailable');

    return inArray(
      s.material_versions.material_id,
      tx.orm
        .select({ id: s.project_materials.material_id })
        .from(s.project_materials)
        .where(eq(s.project_materials.project_id, projectId))
    );
  }

  private cardSnapshot(tx: Transaction, versionId: MaterialVersionId, cardId: MaterialCardId) {
    this.published(tx, versionId, 'flashcards');

    const entry = tx.orm
      .select()
      .from(s.material_flashcard_entries)
      .where(
        and(
          eq(s.material_flashcard_entries.version_id, versionId),
          eq(s.material_flashcard_entries.card_id, cardId)
        )
      )
      .get();

    if (!entry) throw new StudyError('not_found', 'card snapshot missing');

    return entry;
  }

  /** Scheduling belongs to the stable card identity, not to its versioned content. */
  private cardMemory(tx: Transaction, cardId: MaterialCardId, at: bigint): Memory {
    const schedule = tx.orm
      .select()
      .from(s.material_card_schedules)
      .where(eq(s.material_card_schedules.card_id, cardId))
      .get();

    if (!schedule) return this.reviews.first(at);

    return {
      stability: schedule.stability,
      difficulty: schedule.difficulty,
      reps: Number(schedule.reps),
      lapses: Number(schedule.lapses),
      due: schedule.due,
      state: scheduleStates[schedule.state],
      lastReview: schedule.last_review,
      elapsedDays: Number(schedule.elapsed_days),
      scheduledDays: Number(schedule.scheduled_days),
      learningSteps: Number(schedule.learning_steps)
    };
  }

  /** Schedules and records a review against its published snapshot. */
  reviewCard(
    tx: Transaction,
    versionId: MaterialVersionId,
    cardId: MaterialCardId,
    rating: LearningRating,
    at: bigint = this.clock.unixSeconds()
  ): ReviewedCard {
    const snapshot = this.cardSnapshot(tx, versionId, cardId);
    const before = this.cardMemory(tx, cardId, at);

    if (before.lastReview !== null && at < before.lastReview)
      invalid('review precedes previous review');

    const next = this.reviews.review(before, rating, at);
    const values = {
      card_id: cardId,
      due: next.due,
      last_review: next.lastReview,
      elapsed_days: BigInt(next.elapsedDays),
      scheduled_days: BigInt(next.scheduledDays),
      learning_steps: BigInt(next.learningSteps),
      stability: next.stability,
      difficulty: next.difficulty,
      reps: BigInt(next.reps),
      lapses: BigInt(next.lapses),
      state: scheduleStateNames[next.state]
    };

    tx.orm
      .insert(s.material_card_schedules)
      .values(values)
      .onConflictDoUpdate({ target: s.material_card_schedules.card_id, set: values })
      .run();

    const review = required(
      tx.orm
        .insert(s.material_card_reviews)
        .values({
          card_id: cardId,
          version_id: versionId,
          reviewed_at: at,
          rating,
          elapsed_days: before.lastReview === null ? 0 : Number(at - before.lastReview) / 86400
        })
        .returning()
        .get()
    );

    return { snapshot, schedule: values, review };
  }

  reviewHistory(tx: Transaction, input: ReviewHistoryInput): ReviewHistoryPage {
    this.cardSnapshot(tx, input.versionId, input.cardId);

    const rows = tx.orm
      .select({ review: s.material_card_reviews, snapshot: s.material_flashcard_entries })
      .from(s.material_card_reviews)
      .innerJoin(
        s.material_flashcard_entries,
        and(
          eq(s.material_flashcard_entries.version_id, s.material_card_reviews.version_id),
          eq(s.material_flashcard_entries.card_id, s.material_card_reviews.card_id)
        )
      )
      .where(
        and(
          eq(s.material_card_reviews.card_id, input.cardId),
          input.cursor ? lt(s.material_card_reviews.id, input.cursor) : undefined
        )
      )
      .orderBy(desc(s.material_card_reviews.id))
      .limit(input.limit + 1)
      .all();

    return cursorPage(rows, input.limit, (row) => row.review.id);
  }

  private eligible(tx: Transaction, input: Eligibility) {
    const scope = this.projectMaterialScope(tx, input.projectId);
    const midnight = new Date(this.clock.now());

    midnight.setHours(0, 0, 0, 0);

    const since = BigInt(Math.floor(midnight.getTime() / 1000));
    const count = tx.orm.get<{ n: bigint }>(
      sql`SELECT count(*) AS n FROM (SELECT min(reviewed_at) AS first FROM material_card_reviews GROUP BY card_id) WHERE first >= ${since}`
    );
    const allowance = Math.max(0, input.newCardsPerDay - Number(count?.n ?? 0));
    const before = input.before ?? this.clock.unixSeconds();

    return [
      scope,
      input.materialId === undefined
        ? undefined
        : eq(s.material_versions.material_id, input.materialId),
      eq(s.material_versions.status, 'published'),
      isNull(s.materials.archived_at),
      sql`${s.material_versions.number} = (SELECT max(latest.number) FROM material_versions latest WHERE latest.material_id = ${s.material_versions.material_id} AND latest.status = 'published')`,
      lte(dueAt, before),
      sql`(${s.material_card_schedules.reps} > 0 OR ${s.material_flashcard_entries.card_id} IN (
          SELECT e.card_id FROM material_flashcard_entries e
          JOIN material_versions v ON v.id = e.version_id
          JOIN materials m ON m.id = v.material_id
          LEFT JOIN material_card_schedules cs ON cs.card_id = e.card_id
          WHERE v.status = 'published' AND m.archived_at IS NULL
            AND v.number = (SELECT max(latest.number) FROM material_versions latest WHERE latest.material_id = v.material_id AND latest.status = 'published')
            AND coalesce(cs.reps, 0) = 0
            AND coalesce(cs.due, 0) <= ${before}
          ORDER BY coalesce(cs.due, 0), e.card_id LIMIT ${allowance}
        ))`
    ];
  }

  private eligibleCards(tx: Transaction, input: Eligibility & Pick<DueCardsInput, 'cursor'>) {
    return tx.orm
      .select({
        snapshot: s.material_flashcard_entries,
        schedule: s.material_card_schedules,
        due: dueAt
      })
      .from(s.material_flashcard_entries)
      .innerJoin(
        s.material_versions,
        eq(s.material_versions.id, s.material_flashcard_entries.version_id)
      )
      .innerJoin(s.materials, eq(s.materials.id, s.material_versions.material_id))
      .leftJoin(
        s.material_card_schedules,
        eq(s.material_card_schedules.card_id, s.material_flashcard_entries.card_id)
      )
      .where(
        and(
          ...this.eligible(tx, input),
          input.cursor
            ? or(
                gt(dueAt, input.cursor.due),
                and(
                  eq(dueAt, input.cursor.due),
                  gt(s.material_flashcard_entries.card_id, input.cursor.cardId)
                )
              )
            : undefined
        )
      );
  }

  dueCards(tx: Transaction, input: DueCardsInput & { newCardsPerDay: number }): DueCardsPage {
    return cursorPage(
      this.eligibleCards(tx, input)
        .orderBy(asc(dueAt), asc(s.material_flashcard_entries.card_id))
        .limit(input.limit + 1)
        .all(),
      input.limit,
      (row) => ({ due: row.due, cardId: row.snapshot.card_id })
    );
  }

  private dueCount(tx: Transaction, input: Eligibility): number {
    return Number(
      tx.orm.get<{ n: number }>(sql`SELECT count(*) AS n FROM (${this.eligibleCards(tx, input)})`)
        ?.n ?? 0
    );
  }

  private lastStudiedAt(tx: Transaction, projectId: ProjectId): bigint | null {
    const scope = this.projectMaterialScope(tx, projectId);
    const reviewed = tx.orm
      .select({ at: sql<bigint | null>`max(${s.material_card_reviews.reviewed_at})` })
      .from(s.material_card_reviews)
      .innerJoin(
        s.material_versions,
        eq(s.material_versions.id, s.material_card_reviews.version_id)
      )
      .where(scope)
      .get()?.at;
    const finished = tx.orm
      .select({ at: sql<bigint | null>`max(${s.material_quiz_attempts.finished_at})` })
      .from(s.material_quiz_attempts)
      .innerJoin(
        s.material_versions,
        eq(s.material_versions.id, s.material_quiz_attempts.version_id)
      )
      .where(and(scope, eq(s.material_quiz_attempts.status, 'completed')))
      .get()?.at;

    return [reviewed, finished]
      .filter((at) => at != null)
      .map(BigInt)
      .reduce<bigint | null>((latest, at) => (latest !== null && latest > at ? latest : at), null);
  }

  private retry(tx: Transaction, projectId: ProjectId): StudySummary['retry'] {
    const latest = tx.orm
      .select({
        id: s.material_quiz_attempts.id,
        materialId: s.materials.id,
        title: s.materials.title
      })
      .from(s.material_quiz_attempts)
      .innerJoin(
        s.material_versions,
        eq(s.material_versions.id, s.material_quiz_attempts.version_id)
      )
      .innerJoin(s.materials, eq(s.materials.id, s.material_versions.material_id))
      .where(
        and(
          this.projectMaterialScope(tx, projectId),
          eq(s.material_quiz_attempts.status, 'completed'),
          isNull(s.materials.archived_at)
        )
      )
      .orderBy(desc(s.material_quiz_attempts.finished_at), desc(s.material_quiz_attempts.id))
      .get();

    if (!latest) return null;

    const view = this.attemptView(tx, latest.id);
    const score = view.status === 'completed' ? view.scoring.score : null;

    return score !== null && score < 1
      ? { materialId: latest.materialId, title: latest.title }
      : null;
  }

  /** Cards due today, the latest study activity and the latest quiz worth retrying. */
  studySummary(tx: Transaction, projectId: ProjectId, newCardsPerDay: number): StudySummary {
    const endOfToday = new Date(this.clock.now());

    endOfToday.setHours(24, 0, 0, 0);

    return {
      dueToday: this.dueCount(tx, {
        projectId,
        newCardsPerDay,
        before: BigInt(Math.floor(endOfToday.getTime() / 1000) - 1)
      }),
      lastStudiedAt: this.lastStudiedAt(tx, projectId),
      retry: this.retry(tx, projectId)
    };
  }

  private lastAttempt(tx: Transaction, materialId: MaterialId): MaterialProgress['lastAttempt'] {
    const row = tx.orm
      .select({ id: s.material_quiz_attempts.id })
      .from(s.material_quiz_attempts)
      .innerJoin(
        s.material_versions,
        eq(s.material_versions.id, s.material_quiz_attempts.version_id)
      )
      .where(
        and(
          eq(s.material_versions.material_id, materialId),
          eq(s.material_quiz_attempts.status, 'completed')
        )
      )
      .orderBy(desc(s.material_quiz_attempts.finished_at), desc(s.material_quiz_attempts.id))
      .get();

    if (!row) return null;

    const attempt = this.attemptView(tx, row.id);

    if (attempt.status !== 'completed') return null;

    return {
      correct: attempt.questions.filter((question) => question.score === 1).length,
      total: attempt.scoring.questionCount
    };
  }

  /** Compact progress of one material's latest published version. */
  materialProgress(
    tx: Transaction,
    materialId: MaterialId,
    newCardsPerDay: number
  ): MaterialProgress {
    const version = tx.orm
      .select({ id: s.material_versions.id, kind: s.material_versions.kind })
      .from(s.material_versions)
      .where(
        and(
          eq(s.material_versions.material_id, materialId),
          eq(s.material_versions.status, 'published')
        )
      )
      .orderBy(desc(s.material_versions.number))
      .get();

    if (!version) return { materialId, items: 0, lastAttempt: null, dueCards: 0 };

    if (version.kind === 'quiz') {
      const questions = tx.orm
        .select({ n: sql<number>`count(*)` })
        .from(s.material_quiz_questions)
        .where(eq(s.material_quiz_questions.version_id, version.id))
        .get();

      return {
        materialId,
        items: Number(questions?.n ?? 0),
        lastAttempt: this.lastAttempt(tx, materialId),
        dueCards: 0
      };
    }

    const cards = tx.orm
      .select({ n: sql<number>`count(*)` })
      .from(s.material_flashcard_entries)
      .where(eq(s.material_flashcard_entries.version_id, version.id))
      .get();

    return {
      materialId,
      items: Number(cards?.n ?? 0),
      lastAttempt: null,
      dueCards: this.dueCount(tx, { materialId, newCardsPerDay })
    };
  }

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
    const attempt = this.attemptView(tx, row.attempt_id);
    const question = attempt.questions[0];

    if (!question) return invalid('invalid practice attempt');

    const session = { projectId: row.project_id, epoch: row.epoch, questionId: question.id };

    if (row.status === 'answered') {
      if (!sameAnswer(question.answer, answer))
        invalid('practice answer differs from the committed response');

      return { attempt, slotId: null, ...session };
    }

    if (attempt.status !== 'in_progress') invalid('invalid practice attempt');

    const result = this.answerQuestion(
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

      return this.attemptView(tx, row.attempt_id);
    }

    if (!this.activeSlot(tx, slotId)) return null;

    this.assertPracticePublication(tx, row, versionId);

    const attempt = this.startQuiz(tx, {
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

  private assertPracticePublication(tx: Transaction, row: SlotRow, versionId: MaterialVersionId) {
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
          eq(s.material_versions.generation_request_id, row.id)
        )
      )
      .get();

    this.assertPublicationIntent(tx, row);

    const questions = tx.orm
      .select()
      .from(s.material_quiz_questions)
      .where(eq(s.material_quiz_questions.version_id, versionId))
      .all();
    const question = questions[0];

    if (
      !version ||
      !question ||
      questions.length !== 1 ||
      (row.kind === 'open'
        ? question.kind !== 'open'
        : question.kind !== 'single_choice' && question.kind !== 'multiple_choice')
    )
      invalid('invalid practice quiz publication');
  }

  /** Decodes every slot's captured inputs. */
  validateSlots(tx: Transaction): void {
    for (const row of tx.orm.select().from(s.learning_practice_slots).all())
      parseStored(storedInputsSchema, row.inputs);
  }

  // Material retirement

  private history(tx: Transaction, versions: readonly MaterialVersionId[]) {
    const attempts = tx.orm
      .select({ id: s.material_quiz_attempts.id, versionId: s.material_quiz_attempts.version_id })
      .from(s.material_quiz_attempts)
      .where(inArray(s.material_quiz_attempts.version_id, [...versions]))
      .all();
    const slots = tx.orm
      .select()
      .from(s.learning_practice_slots)
      .where(inArray(s.learning_practice_slots.version_id, [...versions]))
      .all();
    const events = attempts.length
      ? tx.orm
          .select({
            eventId: s.workflowEvents.eventId,
            correlationId: s.workflowEvents.correlationId
          })
          .from(s.workflowEvents)
          .where(
            inArray(
              sql<string>`json_extract(${s.workflowEvents.payload}, '$.attemptId')`,
              attempts.map((a) => String(a.id))
            )
          )
          .all()
      : [];

    return {
      attempts,
      slots,
      events,
      requestIds: [...new Set([...slots.map((p) => p.id), ...events.map((e) => e.correlationId)])]
    };
  }

  /** The learning history owned by exact material versions, with a token of its current state. */
  inspectHistory(tx: Transaction, versions: readonly MaterialVersionId[]): MaterialHistory {
    const value = this.history(tx, versions);

    return { token: impactToken(value), requestIds: value.requestIds };
  }

  /** Cancels the practice slots that hold these versions; returns the requests they own. */
  cancelSlots(tx: Transaction, versions: readonly MaterialVersionId[]): readonly string[] {
    const { slots, requestIds } = this.history(tx, versions);

    for (const slot of slots) {
      tx.orm
        .delete(s.learning_practice_inputs)
        .where(eq(s.learning_practice_inputs.slot_id, slot.id))
        .run();
      tx.orm
        .update(s.learning_practice_slots)
        .set({ status: 'cancelled', version_id: null, attempt_id: null })
        .where(eq(s.learning_practice_slots.id, slot.id))
        .run();
    }

    return requestIds;
  }

  /** Deletes the attempts and reviews recorded against these versions. */
  scrubVersions(tx: Transaction, versions: readonly MaterialVersionId[]): void {
    tx.orm
      .delete(s.material_quiz_attempts)
      .where(inArray(s.material_quiz_attempts.version_id, [...versions]))
      .run();
    tx.orm
      .delete(s.material_card_reviews)
      .where(inArray(s.material_card_reviews.version_id, [...versions]))
      .run();
  }

  materialVersionIds(tx: Transaction, materialIds: readonly MaterialId[]): MaterialVersionId[] {
    return tx.orm
      .select({ id: s.material_versions.id })
      .from(s.material_versions)
      .where(inArray(s.material_versions.material_id, [...materialIds]))
      .all()
      .map((v) => v.id);
  }

  /** Deletes the schedules of the cards these materials own. */
  deleteSchedules(tx: Transaction, materialIds: readonly MaterialId[]): void {
    tx.orm
      .delete(s.material_card_schedules)
      .where(
        inArray(
          s.material_card_schedules.card_id,
          tx.orm
            .select({ id: s.material_card_identities.id })
            .from(s.material_card_identities)
            .where(inArray(s.material_card_identities.material_id, [...materialIds]))
        )
      )
      .run();
  }
}

function terminalFailure(status: string): ErrorKind | null {
  if (status === 'cancelled') return 'cancelled';

  return status === 'failed' || status === 'compensation_failed' ? 'internal' : null;
}
