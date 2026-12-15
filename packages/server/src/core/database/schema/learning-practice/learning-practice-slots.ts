import type { ErrorKind } from '../../../../api/errors.ts';
import type { MaterialVersionId, ProjectId, QuizAttemptId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  index,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_quiz_attempts } from '../learning-content/material-quiz-attempts.ts';
import { material_versions } from '../material-versions/material-versions.ts';
import { page_versions } from '../pages/page-versions.ts';
import { project_pages } from '../pages/project-pages.ts';
import { projects } from '../sources/projects.ts';
import { learning_practice_controls } from './learning-practice-controls.ts';

export const learning_practice_slots = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'learning_practice_slots',
  {
    id: text().primaryKey(),
    project_id: integer()
      .$type<ProjectId>()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    epoch: text().notNull(),
    ordinal: integer().$type<bigint>().notNull(),
    kind: text({ enum: ['choice', 'open'] }).notNull(),
    status: text({ enum: ['pending', 'ready', 'answered', 'cancelled'] }).notNull(),
    generation_attempt: integer().$type<bigint>().notNull().default(0n),
    failure_kind: text().$type<ErrorKind>(),
    inputs: text().notNull(),
    version_id: integer()
      .$type<MaterialVersionId>()
      .references(() => material_versions.id),
    attempt_id: integer()
      .$type<QuizAttemptId>()
      .references(() => material_quiz_attempts.id)
  },
  (t) => [
    uniqueIndex('learning_practice_slot_ordinal').on(t.project_id, t.epoch, t.ordinal),
    index('learning_practice_slot_status').on(t.project_id, t.epoch, t.status),
    check(
      'learning_practice_slot_values',
      sql`length(${t.id}) > 0 AND length(${t.epoch}) > 0 AND ${t.ordinal} >= 0 AND ${t.kind} IN ('choice', 'open') AND ${t.status} IN ('pending', 'ready', 'answered', 'cancelled') AND json_valid(${t.inputs}) AND ((${t.version_id} IS NULL) = (${t.attempt_id} IS NULL)) AND (${t.status} NOT IN ('ready', 'answered') OR ${t.version_id} IS NOT NULL)`
    )
  ]
);

export const learningPracticeSlotsSeeder = defineSeeder(learning_practice_slots, {
  references: (reference) => ({
    project: reference.required(projects, { project_id: 'id' }),
    control: reference.required(
      learning_practice_controls,
      { project_id: 'project_id', epoch: 'epoch' },
      { values: { enabled: true } }
    ),
    // The published page of the project that the slot captures as its evidence.
    projectPage: reference.required(project_pages, { project_id: 'project_id' }),
    pageVersion: reference.required(page_versions, {}, { state: 'published' }),
    version: reference.optional(material_versions, { version_id: 'id' }),
    attempt: reference.optional(material_quiz_attempts, { attempt_id: 'id' })
  }),
  align: ({ projectPage }) => ({ pageVersion: projectPage && { page_id: projectPage.page_id } }),
  // The first slot of its epoch, which asks a choice question.
  values: ({ pageVersion }) => ({
    status: 'pending' as const,
    ordinal: 0n,
    kind: 'choice' as const,
    inputs: JSON.stringify([{ kind: 'page', versionId: String(pageVersion.id) }])
  })
});
