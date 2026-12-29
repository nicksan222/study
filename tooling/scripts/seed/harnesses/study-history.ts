import type { MaterialId, MaterialVersionId } from '@study/server/api';
import {
  asc,
  eq,
  material_card_reviews,
  material_card_schedules,
  material_flashcard_entries,
  material_quiz_attempt_choices,
  material_quiz_attempt_ordering_items,
  material_quiz_attempt_questions,
  material_quiz_attempts,
  material_quiz_choices,
  material_quiz_open_answers,
  material_quiz_ordering_items,
  material_quiz_questions,
  material_quiz_responses,
  material_quiz_selections,
  ReviewSchedulerService
} from '@study/server/testing/seed';

import type { AttemptAnswer, QuizAttempt, ReviewSession } from '../types.ts';
import type { SeedHarness } from './scope.ts';

type Attempt = typeof material_quiz_attempts.$inferSelect;

type Question = typeof material_quiz_questions.$inferSelect;

const scheduler = new ReviewSchedulerService();

const scheduleStates = ['new', 'learning', 'review', 'relearning'] as const;

const minute = 60n;

const day = 1440n * minute;

/** Replays the ratings through the application's scheduler, so due dates are the ones it would set. */
export function createReviews(
  { db, now }: SeedHarness,
  version: { readonly id: MaterialVersionId; readonly material_id: MaterialId },
  sessions: readonly ReviewSession[]
) {
  const cards = db
    .select()
    .from(material_flashcard_entries)
    .where(eq(material_flashcard_entries.version_id, version.id))
    .orderBy(asc(material_flashcard_entries.position))
    .all();

  for (const [position, { card_id }] of cards.entries()) {
    let memory = scheduler.first(now);

    for (const session of sessions) {
      const rating = session.ratings[position];

      if (!rating) continue;

      const reviewedAt = now - BigInt(session.daysAgo) * day + BigInt(position) * 20n;
      const elapsed = memory.lastReview === null ? 0n : reviewedAt - memory.lastReview;

      memory = scheduler.review(memory, rating, reviewedAt);
      db.insert(material_card_reviews)
        .values({
          card_id,
          version_id: version.id,
          reviewed_at: reviewedAt,
          rating,
          elapsed_days: Number(elapsed) / Number(day)
        })
        .run();
    }

    if (memory.lastReview === null) continue;

    db.insert(material_card_schedules)
      .values({
        card_id,
        due: memory.due,
        last_review: memory.lastReview,
        elapsed_days: BigInt(memory.elapsedDays),
        scheduled_days: BigInt(memory.scheduledDays),
        learning_steps: BigInt(memory.learningSteps),
        state: scheduleStates[memory.state],
        stability: memory.stability,
        difficulty: memory.difficulty,
        reps: BigInt(memory.reps),
        lapses: BigInt(memory.lapses)
      })
      .run();
  }
}

const quizChoices = ({ db }: SeedHarness, question: Question) =>
  db
    .select()
    .from(material_quiz_choices)
    .where(eq(material_quiz_choices.question_id, question.id))
    .orderBy(asc(material_quiz_choices.position))
    .all();

const orderingItems = ({ db }: SeedHarness, question: Question) =>
  db
    .select()
    .from(material_quiz_ordering_items)
    .where(eq(material_quiz_ordering_items.question_id, question.id))
    .orderBy(asc(material_quiz_ordering_items.position))
    .all();

/** Fixes what the attempt showed, in the order it showed it. */
function presentQuestion(seed: SeedHarness, attempt: Attempt, question: Question) {
  const shown = { attempt_id: attempt.id, question_id: question.id };

  seed.db
    .insert(material_quiz_attempt_questions)
    .values({
      ...shown,
      version_id: attempt.version_id,
      position: question.position,
      matching_order: question.matching_pairs?.map((pair) => pair.definitionId).toReversed()
    })
    .run();

  for (const [position, choice] of quizChoices(seed, question).entries())
    seed.db
      .insert(material_quiz_attempt_choices)
      .values({ ...shown, choice_id: choice.id, position: BigInt(position) })
      .run();

  for (const [position, item] of orderingItems(seed, question).toReversed().entries())
    seed.db
      .insert(material_quiz_attempt_ordering_items)
      .values({ ...shown, item_id: item.id, position: BigInt(position) })
      .run();
}

/** The text stored for a right answer; choices are stored as selections instead. */
function canonicalAnswer(seed: SeedHarness, question: Question): string | null {
  switch (question.kind) {
    case 'ordering':
      return JSON.stringify({
        type: 'ordering',
        itemIds: orderingItems(seed, question).map((item) => item.id.toString())
      });
    case 'matching':
      return JSON.stringify(
        question.matching_pairs?.map(({ termId, definitionId }) => ({ termId, definitionId }))
      );
    case 'open':
    case 'fill_blank':
      return (
        seed.db
          .select()
          .from(material_quiz_open_answers)
          .where(eq(material_quiz_open_answers.question_id, question.id))
          .get()?.reference_answer ?? null
      );
    default:
      return null;
  }
}

/** Selects the named options, or the right ones when the answer names none. */
function selectChoices(
  seed: SeedHarness,
  attempt: Attempt,
  question: Question,
  chosen: readonly string[] | null
) {
  const selected = quizChoices(seed, question).filter((option) =>
    chosen ? chosen.includes(option.text) : option.is_correct
  );

  if (chosen && selected.length !== chosen.length)
    throw new RangeError(`Quiz attempt chose an option missing from "${question.prompt}"`);

  for (const option of selected)
    seed.db
      .insert(material_quiz_selections)
      .values({ attempt_id: attempt.id, question_id: question.id, choice_id: option.id })
      .run();
}

function answerQuestion(
  seed: SeedHarness,
  attempt: Attempt,
  question: Question,
  answer: AttemptAnswer
) {
  const chosen = typeof answer === 'object' && 'chose' in answer ? answer.chose : null;
  const response =
    typeof answer === 'object' && 'wrote' in answer
      ? { answer: answer.wrote, score: answer.score, feedback: answer.feedback }
      : { answer: canonicalAnswer(seed, question), score: chosen ? 0 : 1, feedback: null };

  seed.db
    .insert(material_quiz_responses)
    .values({
      attempt_id: attempt.id,
      question_id: question.id,
      version_id: attempt.version_id,
      question_kind: question.kind,
      ...response
    })
    .run();

  selectChoices(seed, attempt, question, chosen);
}

/** Records a finished attempt that answers every question, in question order. */
export function createAttempt(
  seed: SeedHarness,
  versionId: MaterialVersionId,
  fixture: QuizAttempt
) {
  const { db, now } = seed;
  const started = now - BigInt(fixture.daysAgo) * day;
  const questions = db
    .select()
    .from(material_quiz_questions)
    .where(eq(material_quiz_questions.version_id, versionId))
    .orderBy(asc(material_quiz_questions.position))
    .all();

  if (questions.length !== fixture.answers.length)
    throw new RangeError('A finished quiz attempt answers every question');

  const attempt = db
    .insert(material_quiz_attempts)
    .values({ version_id: versionId, status: 'in_progress', started_at: started })
    .returning()
    .get();

  for (const [index, question] of questions.entries()) {
    presentQuestion(seed, attempt, question);
    answerQuestion(seed, attempt, question, fixture.answers[index] ?? 'correct');
  }

  db.update(material_quiz_attempts)
    .set({ status: 'completed', finished_at: started + BigInt(fixture.minutes) * minute })
    .where(eq(material_quiz_attempts.id, attempt.id))
    .run();
}
