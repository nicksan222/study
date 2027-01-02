import { Injectable } from '@nestjs/common';
import { isTextQuestionKind } from '@study/server/api';
import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { QuizAnswerSubmitted } from '#api/events';
import type {
  MatchingDefinitionId,
  MaterialId,
  MaterialVersionId,
  ProjectId,
  QuizAttemptId,
  QuizChoiceId,
  QuizOrderingItemId,
  QuizQuestionId
} from '#api/ids';
import { Clock } from '#core/clock';
import { quizReferenceAnswers, quizVersionChoices } from '#core/database';
import type { Transaction } from '#core/database';
import { OutboxService } from '#core/outbox';
import { jsonDigest } from '#core/workflows';
import * as s from '#schema';

import type { AttemptsInput, AttemptsPage } from '../dto/attempts-page.dto.ts';
import type {
  AnswerQuestionInput,
  PublishGradeInput,
  StartQuizInput
} from '../dto/quiz-inputs.dto.ts';
import {
  matchingAssociationsSchema,
  orderingAnswerJsonSchema
} from '../entities/quiz-answer.entity.ts';
import type {
  GradingSnapshot,
  GradingState,
  QuizAttempt,
  QuizAttemptCompleted,
  QuizAttemptCompletedQuestion,
  QuizAttemptInProgress
} from '../entities/quiz-attempt.entity.ts';
import * as featureErrors from '../errors.ts';
import { learningRow } from '../support/learning-row.ts';
import { gradingState } from './grading-state.repository.ts';
import type {
  QuestionRow,
  ResponseRow,
  ChoiceRow,
  MatchingPairs,
  MatchingAssociations,
  SnapshotQuestion,
  InProgressQuestion,
  SubmittedAnswer,
  MaterialHistory
} from './learning.repository.types.ts';

export function invalid(message: string): never {
  throw featureErrors.invalidInput(message);
}

function staleGrade(): never {
  throw featureErrors.invalidInput('stale quiz grade');
}

export function cursorPage<T, C>(rows: readonly T[], limit: number, cursor: (row: T) => C) {
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? cursor(learningRow.of(rows[limit - 1])) : null
  };
}

function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items];

  for (let i = result.length - 1; i > 0; i--) {
    const range = i + 1;
    const limit = Math.floor(0x1_0000_0000 / range) * range;
    const random = new Uint32Array(1);

    do crypto.getRandomValues(random);
    while (learningRow.of(random[0]) >= limit);

    const j = learningRow.of(random[0]) % range;

    [result[i], result[j]] = [learningRow.of(result[j]), learningRow.of(result[i])];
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
    learningRow.of(q.matching_pairs ?? undefined),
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

  async published(tx: Transaction, versionId: MaterialVersionId, kind: 'quiz' | 'flashcards') {
    const version = await tx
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

    if (!version) throw featureErrors.notFound('published learning version missing');

    return version;
  }

  private async attemptRow(tx: Transaction, attemptId: QuizAttemptId, writable = false) {
    const row = await tx
      .select()
      .from(s.material_quiz_attempts)
      .where(eq(s.material_quiz_attempts.id, attemptId))
      .get();

    if (!row) throw featureErrors.notFound('quiz attempt missing');

    if (writable && row.status !== 'in_progress') invalid('quiz attempt completed');

    return row;
  }

  private async questions(tx: Transaction, versionId: MaterialVersionId) {
    return tx
      .select()
      .from(s.material_quiz_questions)
      .where(eq(s.material_quiz_questions.version_id, versionId))
      .orderBy(asc(s.material_quiz_questions.position))
      .all();
  }

  /** The attempt's selection with its saved matching order; an attempt without one uses every question. */
  private async attemptQuestions(
    tx: Transaction,
    attemptId: QuizAttemptId
  ): Promise<SnapshotQuestion[]> {
    const attempt = await this.attemptRow(tx, attemptId);
    const selected = await tx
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
      : (await this.questions(tx, attempt.version_id)).map((question) => ({
          ...question,
          matching_order: null
        }));
  }

  private async choices(tx: Transaction, questionId: QuizQuestionId) {
    return tx
      .select()
      .from(s.material_quiz_choices)
      .where(eq(s.material_quiz_choices.question_id, questionId))
      .orderBy(asc(s.material_quiz_choices.position))
      .all();
  }

  private async choiceScore(
    tx: Transaction,
    question: QuestionRow,
    selected: readonly QuizChoiceId[]
  ) {
    if (
      !selected.length ||
      ((question.kind === 'single_choice' || question.kind === 'true_false') &&
        selected.length !== 1) ||
      new Set(selected).size !== selected.length
    )
      invalid('invalid choice cardinality');

    const options = await this.choices(tx, question.id);

    if (selected.some((id) => !options.some((c) => c.id === id)))
      invalid('choice does not belong to question');

    const correct = options.filter((c) => c.is_correct).map((c) => c.id);

    return correct.length === selected.length && correct.every((id) => selected.includes(id))
      ? 1
      : 0;
  }

  /** The private canonical sequence, for validation and completed results. */
  private async orderingItems(tx: Transaction, questionId: QuizQuestionId) {
    return tx
      .select()
      .from(s.material_quiz_ordering_items)
      .where(eq(s.material_quiz_ordering_items.question_id, questionId))
      .orderBy(asc(s.material_quiz_ordering_items.position))
      .all();
  }

  /** One point only for a complete, valid permutation in canonical order. */
  private async orderingScore(
    tx: Transaction,
    questionId: QuizQuestionId,
    selected: readonly QuizOrderingItemId[]
  ) {
    const correct = await this.orderingItems(tx, questionId);

    if (
      selected.length !== correct.length ||
      new Set(selected).size !== selected.length ||
      selected.some((id) => !correct.some((item) => item.id === id))
    )
      invalid('invalid ordering permutation');

    return correct.every((item, index) => item.id === selected[index]) ? 1 : 0;
  }

  /** The stable ordering presentation, without the canonical sequence. */
  private async orderingView(
    tx: Transaction,
    question: SnapshotQuestion,
    response: ResponseRow | undefined,
    attemptId: QuizAttemptId
  ) {
    const items = await this.orderingItems(tx, question.id);
    const presentation = await tx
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
        const item = learningRow.of(items.find((candidate) => candidate.id === entry.item_id));

        return { id: item.id, text: item.text };
      }),
      answer: response ? orderingAnswerJsonSchema.parse(response.answer) : null
    };
  }

  private async choicesByQuestion(
    tx: Transaction,
    attemptId: QuizAttemptId,
    versionId: MaterialVersionId
  ) {
    const all = await quizVersionChoices(tx, versionId);
    const positions = new Map(
      (
        await tx
          .select()
          .from(s.material_quiz_attempt_choices)
          .where(eq(s.material_quiz_attempt_choices.attempt_id, attemptId))
          .all()
      ).map((choice) => [choice.choice_id, choice.position])
    );
    const byQuestion = new Map<QuizQuestionId, ChoiceRow[]>();

    for (const choice of all) {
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
  async attemptView(tx: Transaction, attemptId: QuizAttemptId): Promise<QuizAttempt> {
    const attempt = await this.attemptRow(tx, attemptId);
    const version = await this.published(tx, attempt.version_id, 'quiz');
    const responses = await tx
      .select()
      .from(s.material_quiz_responses)
      .where(eq(s.material_quiz_responses.attempt_id, attemptId))
      .all();
    const selections = await tx
      .select()
      .from(s.material_quiz_selections)
      .where(eq(s.material_quiz_selections.attempt_id, attemptId))
      .all();
    const snapshot = await this.attemptQuestions(tx, attempt.id);
    const questionById = new Map(snapshot.map((q) => [q.id, q]));
    const responseByQuestion = new Map(responses.map((r) => [r.question_id, r]));
    const selectedByQuestion = new Map<QuizQuestionId, QuizChoiceId[]>();

    for (const selection of selections) {
      const selected = selectedByQuestion.get(selection.question_id);

      if (selected) selected.push(selection.choice_id);
      else selectedByQuestion.set(selection.question_id, [selection.choice_id]);
    }

    const choicesByQuestion = await this.choicesByQuestion(tx, attemptId, attempt.version_id);
    const items: InProgressQuestion[] = await Array.fromAsync(snapshot, async (q) => {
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
    const practice = await tx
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

    if (attempt.status === 'in_progress' && attempt.feedback_timing !== 'immediate')
      return {
        ...base,
        status: 'in_progress',
        feedbackTiming: attempt.feedback_timing,
        questions: items,
        results: []
      };

    const references = await quizReferenceAnswers(tx, attempt.version_id);
    const results: QuizAttemptCompletedQuestion[] = await Array.fromAsync(items, async (item) => {
      const response = responseByQuestion.get(item.id);
      const question = learningRow.of(questionById.get(item.id));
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
          correctItemIds: (await this.orderingItems(tx, item.id)).map((entry) => entry.id)
        };

      if (item.kind === 'matching')
        return {
          ...item,
          ...result,
          pairs: scoredPairs(question, item)
        };

      if (!('choices' in item))
        return {
          ...item,
          ...result,
          ...(await this.pendingGradeState(tx, attemptId, item.id, result.grading)),
          referenceAnswer: references.get(item.id) ?? null
        };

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
        results: results.filter((r) => r.answer !== null)
      };

    const graded = results.filter((q) => q.score !== null);
    const earned = graded.reduce((sum, q) => sum + (q.score ?? 0), 0);
    const complete = graded.length === results.length;

    return {
      ...base,
      status: 'completed',
      finishedAt: learningRow.of(attempt.finished_at ?? undefined),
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

  private async selectQuestions(tx: Transaction, input: StartQuizInput) {
    const configuration = input.configuration;
    let selected = (await this.questions(tx, input.versionId)).filter(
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
  async startQuiz(tx: Transaction, input: StartQuizInput): Promise<QuizAttemptInProgress> {
    await this.published(tx, input.versionId, 'quiz');

    const configuration = input.configuration;
    const selected = await this.selectQuestions(tx, input);

    if (!selected.length) invalid('empty quiz selection');

    const row = learningRow.of(
      await tx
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

    await tx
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
        const items = await tx
          .select()
          .from(s.material_quiz_ordering_items)
          .where(eq(s.material_quiz_ordering_items.question_id, question.id))
          .all();

        await tx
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

      const options = await this.choices(tx, question.id);
      const ordered = configuration?.shuffleChoices ? shuffled(options) : options;

      if (ordered.length)
        await tx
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

    const result = await this.attemptView(tx, row.id);

    if (result.status !== 'in_progress') invalid('quiz attempt initialization failed');

    return result;
  }

  private async scoredAnswer(
    tx: Transaction,
    q: QuestionRow,
    answer: AnswerQuestionInput['answer']
  ) {
    if (answer.type === 'ordering') {
      // Scoring validates the permutation before the answer is encoded.
      const score = await this.orderingScore(tx, q.id, answer.itemIds);

      return { answer: z.encode(orderingAnswerJsonSchema, answer), score };
    }

    if (answer.type === 'matching')
      return {
        answer: encodeAssociations(answer.associations),
        score: matchingScore(q.matching_pairs ?? [], answer.associations)
      };

    if (answer.type === 'open') return { answer: answer.answer, score: null };

    return { answer: null, score: await this.choiceScore(tx, q, answer.choiceIds) };
  }

  /** Records a typed response; a practice attempt is answered only through its ready slot. */
  async answerQuestion(
    tx: Transaction,
    input: AnswerQuestionInput,
    practiceSlotId?: string
  ): Promise<QuizAttemptInProgress> {
    const practice = await tx
      .select({ id: s.learning_practice_slots.id, status: s.learning_practice_slots.status })
      .from(s.learning_practice_slots)
      .where(eq(s.learning_practice_slots.attempt_id, input.attemptId))
      .get();

    if (practice && (practice.id !== practiceSlotId || practice.status !== 'ready'))
      invalid('practice attempts must be answered through their practice slot');

    const attempt = await this.attemptRow(tx, input.attemptId, true);
    const q = (await this.attemptQuestions(tx, attempt.id)).find(
      (question) => question.id === input.questionId
    );

    if (!q) return invalid('question does not belong to attempt selection');

    if (input.answer.type !== expectedAnswerKind(q.kind)) invalid('wrong answer kind');

    await tx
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
      ...(await this.scoredAnswer(tx, q, input.answer)),
      feedback: null
    };

    await tx
      .insert(s.material_quiz_responses)
      .values(values)
      .onConflictDoUpdate({
        target: [s.material_quiz_responses.attempt_id, s.material_quiz_responses.question_id],
        set: values
      })
      .run();

    if (input.answer.type === 'choice')
      await tx
        .insert(s.material_quiz_selections)
        .values(
          input.answer.choiceIds.map((choice_id) => ({
            attempt_id: attempt.id,
            question_id: q.id,
            choice_id
          }))
        )
        .run();

    const result = await this.attemptView(tx, attempt.id);

    if (result.status !== 'in_progress') invalid('quiz attempt completed');

    return result;
  }

  /** Settles one committed response before the attempt completes. */
  private async settleResponse(tx: Transaction, q: SnapshotQuestion, attemptId: QuizAttemptId) {
    const where = and(
      eq(s.material_quiz_responses.attempt_id, attemptId),
      eq(s.material_quiz_responses.question_id, q.id)
    );
    const response = await tx.select().from(s.material_quiz_responses).where(where).get();

    if (!response) return;

    const selected = await tx
      .select()
      .from(s.material_quiz_selections)
      .where(
        and(
          eq(s.material_quiz_selections.attempt_id, attemptId),
          eq(s.material_quiz_selections.question_id, q.id)
        )
      )
      .all();
    const settle = async (score: number) =>
      tx.update(s.material_quiz_responses).set({ score, feedback: null }).where(where).run();

    if (q.kind === 'ordering') {
      const answer = orderingAnswerJsonSchema.parse(response.answer);

      if (selected.length) invalid('malformed ordering response');

      await settle(await this.orderingScore(tx, q.id, answer.itemIds));
    } else if (q.kind === 'matching') {
      await settle(matchingScore(q.matching_pairs ?? [], decodeAssociations(response.answer)));
    } else if (isTextQuestionKind(q.kind)) {
      if (!response.answer?.trim() || selected.length) invalid('malformed open response');
    } else {
      await settle(
        await this.choiceScore(
          tx,
          q,
          selected.map((c) => c.choice_id)
        )
      );
    }
  }

  /** Revalidates saved responses before publishing immutable completed results. */
  async finishQuiz(tx: Transaction, attemptId: QuizAttemptId): Promise<QuizAttemptCompleted> {
    const attempt = await this.attemptRow(tx, attemptId, true);

    for (const q of await this.attemptQuestions(tx, attempt.id))
      await this.settleResponse(tx, q, attempt.id);

    await tx
      .update(s.material_quiz_attempts)
      .set({ status: 'completed', finished_at: this.clock.unixSeconds() })
      .where(eq(s.material_quiz_attempts.id, attempt.id))
      .run();

    const result = await this.attemptView(tx, attempt.id);

    if (result.status !== 'completed') invalid('quiz completion failed');

    return result;
  }

  async attempts(tx: Transaction, input: AttemptsInput): Promise<AttemptsPage> {
    const rows = (
      await tx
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
            await this.projectMaterialScope(tx, input.projectId),
            input.materialId ? eq(s.material_versions.material_id, input.materialId) : undefined,
            input.cursor ? lt(s.material_quiz_attempts.id, input.cursor) : undefined
          )
        )
        .orderBy(desc(s.material_quiz_attempts.id))
        .limit(input.limit + 1)
        .all()
    ).map(({ attempt, materialId }) => ({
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

  /** What holds back the grade of a written answer; an unanswered or graded one waits for nothing. */
  private async pendingGradeState(
    tx: Transaction,
    attemptId: QuizAttemptId,
    questionId: QuizQuestionId,
    grading: ReturnType<typeof responseGrading>
  ): Promise<GradingState> {
    if (grading !== 'ungraded') return {};

    const submission = await this.latestSubmission(tx, attemptId, questionId);

    return submission ? gradingState(tx, submission.eventId) : {};
  }

  /** The latest answer submission recorded for one attempt question. */
  private async latestSubmission(
    tx: Transaction,
    attemptId: QuizAttemptId,
    questionId: QuizQuestionId
  ): Promise<QuizAnswerSubmitted | null> {
    const latest = await tx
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

  private async gradingAnswer(
    tx: Transaction,
    event: SubmittedAnswer,
    version: typeof s.material_versions.$inferSelect
  ) {
    const submittedResponse = and(
      eq(s.material_quiz_responses.question_id, s.material_quiz_questions.id),
      eq(s.material_quiz_responses.version_id, s.material_quiz_questions.version_id),
      eq(s.material_quiz_responses.attempt_id, event.attemptId)
    );

    return tx
      .select({
        question: s.material_quiz_questions,
        response: s.material_quiz_responses,
        reference: s.material_quiz_open_answers
      })
      .from(s.material_quiz_questions)
      .innerJoin(s.material_quiz_responses, submittedResponse)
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
  async gradingSnapshot(
    tx: Transaction,
    event: SubmittedAnswer,
    allowGraded = false
  ): Promise<GradingSnapshot> {
    const latest = await this.latestSubmission(tx, event.attemptId, event.questionId);

    if (latest?.answerHash !== event.answerHash) return staleGrade();

    const attempt = await this.attemptRow(tx, event.attemptId);
    const version = await this.published(tx, attempt.version_id, 'quiz');

    if (!(await this.attemptQuestions(tx, attempt.id)).some((q) => q.id === event.questionId))
      return staleGrade();

    const row = await this.gradingAnswer(tx, event, version);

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
  async publishGrade(tx: Transaction, input: PublishGradeInput): Promise<QuizAttempt> {
    const latest = await this.latestSubmission(tx, input.attemptId, input.questionId);

    if (!latest || latest.answerHash !== input.expectedAnswerHash) return staleGrade();

    await this.gradingSnapshot(tx, latest, true);

    const attempt = await this.attemptRow(tx, input.attemptId);
    const where = and(
      eq(s.material_quiz_responses.attempt_id, attempt.id),
      eq(s.material_quiz_responses.question_id, input.questionId)
    );
    const response = await tx.select().from(s.material_quiz_responses).where(where).get();

    if (response && response.score !== null) return this.attemptView(tx, attempt.id);

    if (!response || !isTextQuestionKind(response.question_kind) || !response.answer?.trim())
      invalid('open response required');

    await tx
      .update(s.material_quiz_responses)
      .set({ score: input.score, feedback: input.feedback })
      .where(where)
      .run();

    return this.attemptView(tx, attempt.id);
  }

  async projectMaterialScope(tx: Transaction, projectId?: ProjectId) {
    if (projectId === undefined) return undefined;

    if (!(await tx.select().from(s.projects).where(eq(s.projects.id, projectId)).get()))
      throw featureErrors.notFound('Collection scope is unavailable');

    return inArray(
      s.material_versions.material_id,
      tx
        .select({ id: s.project_materials.material_id })
        .from(s.project_materials)
        .where(eq(s.project_materials.project_id, projectId))
    );
  }

  // Material retirement

  private async history(tx: Transaction, versions: readonly MaterialVersionId[]) {
    const attempts = await tx
      .select({ id: s.material_quiz_attempts.id, versionId: s.material_quiz_attempts.version_id })
      .from(s.material_quiz_attempts)
      .where(inArray(s.material_quiz_attempts.version_id, [...versions]))
      .all();
    const slots = await tx
      .select()
      .from(s.learning_practice_slots)
      .where(inArray(s.learning_practice_slots.version_id, [...versions]))
      .all();
    const events = attempts.length
      ? await tx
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
  async inspectHistory(
    tx: Transaction,
    versions: readonly MaterialVersionId[]
  ): Promise<MaterialHistory> {
    const value = await this.history(tx, versions);

    return { token: jsonDigest(value), requestIds: value.requestIds };
  }

  /** Cancels the practice slots that hold these versions; returns the requests they own. */
  async cancelSlots(
    tx: Transaction,
    versions: readonly MaterialVersionId[]
  ): Promise<readonly string[]> {
    const { slots, requestIds } = await this.history(tx, versions);

    for (const slot of slots) {
      await tx
        .delete(s.learning_practice_inputs)
        .where(eq(s.learning_practice_inputs.slot_id, slot.id))
        .run();
      await tx
        .update(s.learning_practice_slots)
        .set({ status: 'cancelled', version_id: null, attempt_id: null })
        .where(eq(s.learning_practice_slots.id, slot.id))
        .run();
    }

    return requestIds;
  }

  /** Deletes the attempts and reviews recorded against these versions. */
  async scrubVersions(tx: Transaction, versions: readonly MaterialVersionId[]): Promise<void> {
    await tx
      .delete(s.material_quiz_attempts)
      .where(inArray(s.material_quiz_attempts.version_id, [...versions]))
      .run();
    await tx
      .delete(s.material_card_reviews)
      .where(inArray(s.material_card_reviews.version_id, [...versions]))
      .run();
  }

  async materialVersionIds(
    tx: Transaction,
    materialIds: readonly MaterialId[]
  ): Promise<MaterialVersionId[]> {
    return (
      await tx
        .select({ id: s.material_versions.id })
        .from(s.material_versions)
        .where(inArray(s.material_versions.material_id, [...materialIds]))
        .all()
    ).map((v) => v.id);
  }

  /** Deletes the schedules of the cards these materials own. */
  async deleteSchedules(tx: Transaction, materialIds: readonly MaterialId[]): Promise<void> {
    await tx
      .delete(s.material_card_schedules)
      .where(
        inArray(
          s.material_card_schedules.card_id,
          tx
            .select({ id: s.material_card_identities.id })
            .from(s.material_card_identities)
            .where(inArray(s.material_card_identities.material_id, [...materialIds]))
        )
      )
      .run();
  }
}
