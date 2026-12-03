/** @file Seeds study material versions that only material generation writes. */

import type { MaterialId, MaterialVersionId, ProjectId } from '@study/contracts';
import * as s from '@study/db';
import { eq } from '@study/db';
import type { ServerContext } from '@study/server';

type Orm = ServerContext['db']['orm'];

type Kind = 'quiz' | 'flashcards';

/** Insert a material, linked to `projectId` when given. */
export function seedMaterial(orm: Orm, kind: Kind, title: string, projectId?: ProjectId) {
  const material = orm
    .insert(s.materials)
    .values({ kind, title, created_at: 1n, updated_at: 1n })
    .returning()
    .get();

  if (projectId !== undefined)
    orm
      .insert(s.project_materials)
      .values({ project_id: projectId, material_id: material.id })
      .run();

  return material;
}

/** Insert an unpublished version of a material. */
export function seedVersion(orm: Orm, materialId: MaterialId, kind: Kind, number = 1n) {
  return orm
    .insert(s.material_versions)
    .values({ material_id: materialId, kind, number, created_at: 1n })
    .returning()
    .get();
}

export function publishVersion(orm: Orm, versionId: MaterialVersionId) {
  orm
    .update(s.material_versions)
    .set({ status: 'published', published_at: 1n })
    .where(eq(s.material_versions.id, versionId))
    .run();
}

/** Insert an unpublished quiz version holding one open question. */
export function seedOpenQuiz(
  orm: Orm,
  materialId: MaterialId,
  {
    number = 1n,
    prompt,
    explanation = prompt,
    reference = `${prompt} reference`
  }: { number?: bigint; prompt: string; explanation?: string; reference?: string }
) {
  const version = seedVersion(orm, materialId, 'quiz', number);

  orm.insert(s.material_quiz_versions).values({ version_id: version.id }).run();
  const question = orm
    .insert(s.material_quiz_questions)
    .values({ version_id: version.id, position: 0n, kind: 'open', prompt, explanation })
    .returning()
    .get();

  orm
    .insert(s.material_quiz_open_answers)
    .values({ question_id: question.id, reference_answer: reference })
    .run();

  return { version, question };
}
