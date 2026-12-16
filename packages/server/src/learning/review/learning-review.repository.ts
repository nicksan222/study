import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import { and, asc, count, desc, eq, gt, isNull, lt, lte, or, sql } from '#core/database/index';
import * as s from '#core/database/index';
import { ReviewSchedulerService } from '#core/scheduling/review-scheduler.service';
import type { Memory } from '#core/scheduling/review-scheduler.service';

import type { MaterialCardId, MaterialId, MaterialVersionId, ProjectId } from '../../api/ids.ts';
import type { DueCardsInput, DueCardsPage } from '../dto/due-cards-page.dto.ts';
import type { ReviewHistoryInput, ReviewHistoryPage } from '../dto/review-history-page.dto.ts';
import type { ReviewedCard } from '../entities/flashcard.entity.ts';
import type { LearningRating } from '../entities/learning.entity.ts';
import type { MaterialProgress, StudySummary } from '../entities/study-progress.entity.ts';
import * as featureErrors from '../errors.ts';
import { LearningRepository, cursorPage, invalid } from '../quizzes/learning.repository.ts';
import { learningRow } from '../support/learning-row.ts';
import type { Eligibility } from './learning-review.repository.types.ts';

const scheduleStates = { new: 0, learning: 1, review: 2, relearning: 3 } as const;

const scheduleStateNames = ['new', 'learning', 'review', 'relearning'] as const;

/** Unscheduled cards use a stable zero due value for pagination. */
const dueAt = sql<bigint>`coalesce(${s.material_card_schedules.due}, 0)`.mapWith(
  s.material_card_schedules.due
);

@Injectable()
export class LearningReviewRepository {
  constructor(
    private readonly clock: Clock,
    private readonly reviews: ReviewSchedulerService,
    private readonly quizzes: LearningRepository
  ) {}

  private async cardSnapshot(
    tx: Transaction,
    versionId: MaterialVersionId,
    cardId: MaterialCardId
  ) {
    await this.quizzes.published(tx, versionId, 'flashcards');

    const entry = await tx.orm
      .select()
      .from(s.material_flashcard_entries)
      .where(
        and(
          eq(s.material_flashcard_entries.version_id, versionId),
          eq(s.material_flashcard_entries.card_id, cardId)
        )
      )
      .get();

    if (!entry) throw featureErrors.notFound('card snapshot missing');

    return entry;
  }

  /** Scheduling belongs to the stable card identity, not to its versioned content. */
  private async cardMemory(tx: Transaction, cardId: MaterialCardId, at: bigint): Promise<Memory> {
    const schedule = await tx.orm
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
  async reviewCard(
    tx: Transaction,
    versionId: MaterialVersionId,
    cardId: MaterialCardId,
    rating: LearningRating,
    at: bigint = this.clock.unixSeconds()
  ): Promise<ReviewedCard> {
    const snapshot = await this.cardSnapshot(tx, versionId, cardId);
    const before = await this.cardMemory(tx, cardId, at);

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

    await tx.orm
      .insert(s.material_card_schedules)
      .values(values)
      .onConflictDoUpdate({ target: s.material_card_schedules.card_id, set: values })
      .run();

    const review = learningRow.of(
      await tx.orm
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

  async reviewHistory(tx: Transaction, input: ReviewHistoryInput): Promise<ReviewHistoryPage> {
    await this.cardSnapshot(tx, input.versionId, input.cardId);

    const rows = await tx.orm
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

  private async eligible(tx: Transaction, input: Eligibility) {
    const scope = await this.quizzes.projectMaterialScope(tx, input.projectId);
    const midnight = new Date(this.clock.now());

    midnight.setHours(0, 0, 0, 0);

    const since = BigInt(Math.floor(midnight.getTime() / 1000));
    const count = await tx.orm.get<{ n: bigint }>(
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

  private async eligibleCards(tx: Transaction, input: Eligibility & Pick<DueCardsInput, 'cursor'>) {
    const afterCursor = input.cursor
      ? or(
          gt(dueAt, input.cursor.due),
          and(
            eq(dueAt, input.cursor.due),
            gt(s.material_flashcard_entries.card_id, input.cursor.cardId)
          )
        )
      : undefined;

    return {
      query: tx.orm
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
        .where(and(...(await this.eligible(tx, input)), afterCursor))
    };
  }

  async dueCards(
    tx: Transaction,
    input: DueCardsInput & { newCardsPerDay: number }
  ): Promise<DueCardsPage> {
    return cursorPage(
      await (
        await this.eligibleCards(tx, input)
      ).query
        .orderBy(asc(dueAt), asc(s.material_flashcard_entries.card_id))
        .limit(input.limit + 1)
        .all(),
      input.limit,
      (row) => ({ due: row.due, cardId: row.snapshot.card_id })
    );
  }

  private async dueCount(tx: Transaction, input: Eligibility): Promise<number> {
    const { query } = await this.eligibleCards(tx, input);
    const result = await tx.orm.select({ total: count() }).from(query.as('eligible_cards')).get();

    return result?.total ?? 0;
  }

  private async lastStudiedAt(tx: Transaction, projectId: ProjectId): Promise<bigint | null> {
    const scope = await this.quizzes.projectMaterialScope(tx, projectId);
    const reviewed = (
      await tx.orm
        .select({ at: sql<bigint | null>`max(${s.material_card_reviews.reviewed_at})` })
        .from(s.material_card_reviews)
        .innerJoin(
          s.material_versions,
          eq(s.material_versions.id, s.material_card_reviews.version_id)
        )
        .where(scope)
        .get()
    )?.at;
    const finished = (
      await tx.orm
        .select({ at: sql<bigint | null>`max(${s.material_quiz_attempts.finished_at})` })
        .from(s.material_quiz_attempts)
        .innerJoin(
          s.material_versions,
          eq(s.material_versions.id, s.material_quiz_attempts.version_id)
        )
        .where(and(scope, eq(s.material_quiz_attempts.status, 'completed')))
        .get()
    )?.at;

    return [reviewed, finished]
      .filter((at) => at != null)
      .map(BigInt)
      .reduce<bigint | null>((latest, at) => (latest !== null && latest > at ? latest : at), null);
  }

  private async retry(tx: Transaction, projectId: ProjectId): Promise<StudySummary['retry']> {
    const latest = await tx.orm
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
          await this.quizzes.projectMaterialScope(tx, projectId),
          eq(s.material_quiz_attempts.status, 'completed'),
          isNull(s.materials.archived_at)
        )
      )
      .orderBy(desc(s.material_quiz_attempts.finished_at), desc(s.material_quiz_attempts.id))
      .get();

    if (!latest) return null;

    const view = await this.quizzes.attemptView(tx, latest.id);
    const score = view.status === 'completed' ? view.scoring.score : null;

    return score !== null && score < 1
      ? { materialId: latest.materialId, title: latest.title }
      : null;
  }

  /** Cards due today, the latest study activity and the latest quiz worth retrying. */
  async studySummary(
    tx: Transaction,
    projectId: ProjectId,
    newCardsPerDay: number
  ): Promise<StudySummary> {
    const endOfToday = new Date(this.clock.now());

    endOfToday.setHours(24, 0, 0, 0);

    return {
      dueToday: await this.dueCount(tx, {
        projectId,
        newCardsPerDay,
        before: BigInt(Math.floor(endOfToday.getTime() / 1000) - 1)
      }),
      lastStudiedAt: await this.lastStudiedAt(tx, projectId),
      retry: await this.retry(tx, projectId)
    };
  }

  private async lastAttempt(
    tx: Transaction,
    materialId: MaterialId
  ): Promise<MaterialProgress['lastAttempt']> {
    const row = await tx.orm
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

    const attempt = await this.quizzes.attemptView(tx, row.id);

    if (attempt.status !== 'completed') return null;

    return {
      correct: attempt.questions.filter((question) => question.score === 1).length,
      total: attempt.scoring.questionCount
    };
  }

  /** Compact progress of one material's latest published version. */
  async materialProgress(
    tx: Transaction,
    materialId: MaterialId,
    newCardsPerDay: number
  ): Promise<MaterialProgress> {
    const version = await tx.orm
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
      const questions = await tx.orm
        .select({ n: sql<number>`count(*)` })
        .from(s.material_quiz_questions)
        .where(eq(s.material_quiz_questions.version_id, version.id))
        .get();

      return {
        materialId,
        items: Number(questions?.n ?? 0),
        lastAttempt: await this.lastAttempt(tx, materialId),
        dueCards: 0
      };
    }

    const cards = await tx.orm
      .select({ n: sql<number>`count(*)` })
      .from(s.material_flashcard_entries)
      .where(eq(s.material_flashcard_entries.version_id, version.id))
      .get();

    return {
      materialId,
      items: Number(cards?.n ?? 0),
      lastAttempt: null,
      dueCards: await this.dueCount(tx, { materialId, newCardsPerDay })
    };
  }
}
