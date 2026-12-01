/** @file Lists a learner’s prior quiz attempts. */

import type { attemptsInputSchema } from '@study/contracts';
import { and, desc, eq, lt } from '@study/db';
import * as s from '@study/db';
import { cursorPage } from '@study/server';
import type { StoreResources } from '@study/server';

import { projectMaterialScope } from './project-scope.ts';

type Input = typeof attemptsInputSchema.Type;

export function makeListAttempts(resources: StoreResources) {
  const { db } = resources;
  const listAttempts = (input: Input) => {
    const scope = projectMaterialScope(db, input.projectId);

    const rows = db.orm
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
          scope,
          input.materialId ? eq(s.material_versions.material_id, input.materialId) : undefined,
          input.cursor ? lt(s.material_quiz_attempts.id, input.cursor) : undefined
        )
      )
      .orderBy(desc(s.material_quiz_attempts.id))
      .limit(input.limit + 1)
      .all();

    return cursorPage(rows, input.limit, (row) => row.attempt.id);
  };

  return {
    listAttempts
  };
}
