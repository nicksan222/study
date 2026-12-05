import { Injectable } from '@nestjs/common';
import {
  isTextQuestionKind,
  matchingAssociationsSchema,
  orderingAnswerJsonSchema,
  StudyError
} from '@study/contracts';
import type {
  AnswerQuestionInput,
  AttemptsInput,
  AttemptsPage,
  GradingSnapshot,
  MatchingDefinitionId,
  MaterialId,
  MaterialVersionId,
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
  StartQuizInput
} from '@study/contracts';
import { z } from 'zod';

import { Clock } from '../core/clock/clock.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { and, asc, desc, eq, inArray, lt, sql } from '../core/database/index.ts';
import * as s from '../core/database/index.ts';
import { quizReferenceAnswers } from '../core/database/learning-content.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { jsonDigest } from '../core/workflows/schema-json.service.ts';

type QuestionRow = typeof s.material_quiz_questions.$inferSelect;

type ResponseRow = typeof s.material_quiz_responses.$inferSelect;

type ChoiceRow = typeof s.material_quiz_choices.$inferSelect;

type MatchingPairs = NonNullable<QuestionRow['matching_pairs']>;

type MatchingAssociations = z.infer<typeof matchingAssociationsSchema>;

type SnapshotQuestion = QuestionRow & { matching_order: MatchingDefinitionId[] | null };

type InProgressQuestion = QuizAttemptInProgress['questions'][number];

type SubmittedAnswer = Pick<QuizAnswerSubmitted, 'attemptId' | 'questionId' | 'answerHash'>;

/** What learning history an exact set of material versions owns. */
export interface MaterialHistory {
  readonly token: string;
  readonly requestIds: readonly string[];
}

export function invalid(message: string): never {
  throw new StudyError('invalid_input', message);
}

function staleGrade(): never {
  throw new StudyError('invalid_input', 'stale quiz grade');
}

export function required<T>(row: T | undefined): T {
  if (row === undefined) throw new StudyError('internal', 'expected row is missing');

  return row;
}

export function cursorPage<T, C>(rows: readonly T[], limit: number, cursor: (row: T) => C) {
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

function isTextResponse(question: QuestionRow, response: ResponseRow): boolean {
  return isTextQuestionKind(question.kind) && response.question_kind === question.kind;
}

function hasGradingText(answer: string | null, reference: string): answer is string {
  return Boolean(answer?.trim() && reference.trim());
}

function matchingQuestion(q: SnapshotQuestion, response: ResponseRow | undefined) {
  return matchingView(
    required(q.matching_pairs ?? undefined),
    q.matching_order ?? [],
    response?.answer ?? null
  );
}

function scoredPairs(
  question: QuestionRow,
  item: Extract<InProgressQuestion, { kind: 'matching' }>
) {
  return (question.matching_pairs ?? []).map(({ termId, definitionId }) => ({
    termId,
    definitionId,
    score: item.answer?.associations.some(
      (answer) => answer.termId === termId && answer.definitionId === definitionId
    )
      ? 1
      : 0
  }));
}

/** Distinguishes unanswered responses from pending and settled grades. */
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
/** Quiz definitions, attempt snapshots, grading and material history. */
@Injectable()
export class LearningRepository {
  constructor(
    private readonly clock: Clock,
    private readonly outbox: OutboxService
  ) {}

  // Quiz definitions and attempt snapshots

  published(tx: Transaction, versionId: MaterialVersionId, kind: 'quiz' | 'flashcards') {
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

      if (q.kind === 'matching')
        return {
          ...base,
          ...matchingQuestion(q, response)
        };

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
    const references = quizReferenceAnswers(tx, attempt.version_id);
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
          pairs: scoredPairs(question, item)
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

  private gradingAnswer(
    tx: Transaction,
    event: SubmittedAnswer,
    version: typeof s.material_versions.$inferSelect
  ) {
    return tx.orm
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
          eq(s.material_quiz_responses.attempt_id, event.attemptId)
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
  }

  /** The submitted text and its reference, while the submission is still the latest one. */
  gradingSnapshot(tx: Transaction, event: SubmittedAnswer, allowGraded = false): GradingSnapshot {
    const latest = this.latestSubmission(tx, event.attemptId, event.questionId);

    if (latest?.answerHash !== event.answerHash) return staleGrade();

    const attempt = this.attemptRow(tx, event.attemptId);
    const version = this.published(tx, attempt.version_id, 'quiz');

    if (!this.attemptQuestions(tx, attempt.id).some((q) => q.id === event.questionId))
      return staleGrade();

    const row = this.gradingAnswer(tx, event, version);

    if (
      !row ||
      !isTextResponse(row.question, row.response) ||
      !hasGradingText(row.response.answer, row.reference.reference_answer) ||
      (!allowGraded && row.response.score !== null) ||
      jsonDigest([row.response.answer, latest.eventId]) !== event.answerHash
    )
      return staleGrade();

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

  projectMaterialScope(tx: Transaction, projectId?: ProjectId) {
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

    return { token: jsonDigest(value), requestIds: value.requestIds };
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
