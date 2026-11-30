/**
 * @file Summarizes a subject's study state: cards due today, the latest study activity and
 * the most recent quiz worth retrying.
 */

import type { ProjectId } from '@study/contracts';
import { and, desc, eq, isNull, sql } from '@study/db';
import * as s from '@study/db';
import type { StoreResources } from '@study/server';

import { makeDueCards } from './due-cards.ts';
import { projectMaterialScope } from './project-scope.ts';
import { makeQuiz } from './quiz.ts';

type Input = {
  projectId: ProjectId;
  newCardsPerDay: number;
};

export function makeStudySummary(resources: StoreResources) {
  const { db, clock } = resources;
  const { dueCount } = makeDueCards(resources);
  const { attemptView } = makeQuiz(resources);

  const endOfToday = () => {
    const midnight = new Date(clock.currentTimeMillisUnsafe());

    midnight.setHours(24, 0, 0, 0);

    return BigInt(Math.floor(midnight.getTime() / 1000) - 1);
  };

  const lastStudiedAt = (projectId: ProjectId) => {
    const scope = projectMaterialScope(db, projectId);
    const reviewed = db.orm
      .select({ at: sql<bigint | null>`max(${s.material_card_reviews.reviewed_at})` })
      .from(s.material_card_reviews)
      .innerJoin(
        s.material_versions,
        eq(s.material_versions.id, s.material_card_reviews.version_id)
      )
      .where(scope)
      .get()?.at;
    const finished = db.orm
      .select({ at: sql<bigint | null>`max(${s.material_quiz_attempts.finished_at})` })
      .from(s.material_quiz_attempts)
      .innerJoin(
        s.material_versions,
        eq(s.material_versions.id, s.material_quiz_attempts.version_id)
      )
      .where(and(scope, eq(s.material_quiz_attempts.status, 'completed')))
      .get()?.at;
    const times = [reviewed, finished].filter((at) => at != null).map(BigInt);

    return times.reduce<bigint | null>((latest, at) => (latest && latest > at ? latest : at), null);
  };

  const retry = (projectId: ProjectId) => {
    const latest = db.orm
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
          projectMaterialScope(db, projectId),
          eq(s.material_quiz_attempts.status, 'completed'),
          isNull(s.materials.archived_at)
        )
      )
      .orderBy(desc(s.material_quiz_attempts.finished_at), desc(s.material_quiz_attempts.id))
      .get();

    if (!latest) return null;

    const view = attemptView(latest.id);
    const score = view.status === 'completed' ? view.scoring.score : null;

    return score !== null && score < 1
      ? { materialId: latest.materialId, title: latest.title }
      : null;
  };

  const studySummary = (input: Input) => ({
    dueToday: dueCount({ ...input, before: endOfToday() }),
    lastStudiedAt: lastStudiedAt(input.projectId),
    retry: retry(input.projectId)
  });

  return { studySummary };
}
