import type { MaterialVersionId, QuizAttemptId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_versions } from '../material-versions/material-versions.ts';
import { material_quiz_versions } from './material-quiz-versions.ts';

export const material_quiz_attempts = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_quiz_attempts',
  {
    feedback_timing: text({ enum: ['end', 'immediate'] })
      .notNull()
      .default('end'),
    id: entityId<QuizAttemptId>(),
    version_id: integer().$type<MaterialVersionId>().notNull(),
    status: text({ enum: ['in_progress', 'completed'] }).notNull(),
    started_at: integer().$type<bigint>().notNull(),
    finished_at: integer().$type<bigint>()
  },
  (t) => [
    foreignKey({ columns: [t.version_id], foreignColumns: [material_quiz_versions.version_id] })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('material_quiz_attempts_version').on(t.id, t.version_id),
    index('material_quiz_attempts_version_fk').on(t.version_id),
    check(
      'material_quiz_attempts_values',
      sql`status IN ('in_progress','completed') AND typeof(started_at) = 'integer' AND started_at >= 0 AND (finished_at IS NULL OR (typeof(finished_at) = 'integer' AND finished_at >= started_at)) AND ((status = 'completed' AND finished_at IS NOT NULL) OR (status = 'in_progress' AND finished_at IS NULL))`
    )
  ]
);

export const materialQuizAttemptsSeeder = defineSeeder(material_quiz_attempts, {
  references: (reference) => ({
    // Attempts start only on a published quiz.
    published: reference.required(
      material_versions,
      { version_id: 'id' },
      { state: 'published', values: { kind: 'quiz' } }
    ),
    version: reference.required(
      material_quiz_versions,
      { version_id: 'version_id' },
      { state: 'published' }
    )
  })
});
