/** @file Summarizes a learner's progress on practice materials for compact listings. */

import type { MaterialId, materialProgressSchema } from '@study/contracts';
import { and, desc, eq, sql } from '@study/db';
import * as s from '@study/db';
import type { StoreResources } from '@study/server';

import { makeQuiz, now } from './quiz.ts';

type Progress = typeof materialProgressSchema.Type;

export function makeMaterialProgress(resources: StoreResources) {
  const { db, clock } = resources;
  const { attemptView } = makeQuiz(resources);

  function publishedVersion(materialId: MaterialId) {
    return db.orm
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
  }

  function lastAttempt(materialId: MaterialId): Progress['lastAttempt'] {
    const row = db.orm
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

    const attempt = attemptView(row.id);

    if (attempt.status !== 'completed') return null;

    return {
      correct: attempt.questions.filter((question) => question.score === 1).length,
      total: attempt.scoring.questionCount
    };
  }

  function progress(materialId: MaterialId): Progress {
    const version = publishedVersion(materialId);

    if (!version) return { materialId, items: 0, lastAttempt: null, dueCards: 0 };

    if (version.kind === 'quiz') {
      const questions = db.orm
        .select({ n: sql<number>`count(*)` })
        .from(s.material_quiz_questions)
        .where(eq(s.material_quiz_questions.version_id, version.id))
        .get();

      return {
        materialId,
        items: Number(questions?.n ?? 0),
        lastAttempt: lastAttempt(materialId),
        dueCards: 0
      };
    }

    const cards = db.orm
      .select({
        n: sql<number>`count(*)`,
        due: sql<number>`coalesce(sum(coalesce(${s.material_card_schedules.due}, 0) <= ${now(clock)}), 0)`
      })
      .from(s.material_flashcard_entries)
      .leftJoin(
        s.material_card_schedules,
        eq(s.material_card_schedules.card_id, s.material_flashcard_entries.card_id)
      )
      .where(eq(s.material_flashcard_entries.version_id, version.id))
      .get();

    return {
      materialId,
      items: Number(cards?.n ?? 0),
      lastAttempt: null,
      dueCards: Number(cards?.due ?? 0)
    };
  }

  return {
    materialProgress: (materialIds: readonly MaterialId[]) => materialIds.map(progress)
  };
}
