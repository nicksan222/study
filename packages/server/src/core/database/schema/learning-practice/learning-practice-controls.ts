import type { ProjectId } from '../../../../api/ids.ts';
import { sqliteBoolean } from '../../column-types.ts';
import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { projects } from '../sources/projects.ts';

export const learning_practice_controls = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'learning_practice_controls',
  {
    project_id: integer()
      .$type<ProjectId>()
      .primaryKey()
      .references(() => projects.id, { onDelete: 'cascade' }),
    epoch: text().notNull(),
    enabled: sqliteBoolean().notNull()
  },
  (t) => [
    check(
      'learning_practice_control_values',
      sql`length(${t.epoch}) > 0 AND ${t.enabled} IN (0, 1)`
    )
  ]
);

export const learningPracticeControlsSeeder = defineSeeder(learning_practice_controls, {
  references: (reference) => ({
    project: reference.required(projects, { project_id: 'id' })
  })
});
