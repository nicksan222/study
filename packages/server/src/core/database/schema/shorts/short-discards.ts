import type { ProjectId } from '#api/ids';

import { defineSeeder } from '../../seeder.ts';
import { check, defineTable, index, integer, sql, text } from '../shared.ts';
import { projects } from '../sources/projects.ts';

/**
 * What deleted requests of a subject had been made from, so its feed goes on with other material
 * instead of starting over with theirs.
 */
export const short_discards = defineTable({
  role: 'internal',
  reason: 'Only the order in which study material is used, never shown'
})(
  'short_discards',
  {
    /** The id the request had. */
    id: text().primaryKey(),
    project_id: integer()
      .$type<ProjectId>()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The study inputs as the request stored them. */
    inputs: text().notNull(),
    /** When the request was made, not when it was deleted. */
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    index('short_discards_project').on(t.project_id),
    check('short_discards_inputs_check', sql`json_valid(${t.inputs})`)
  ]
);

export const shortDiscardsSeeder = defineSeeder(short_discards, {
  references: (reference) => ({ project: reference.required(projects, { project_id: 'id' }) }),
  values: () => ({ inputs: '[]' })
});
