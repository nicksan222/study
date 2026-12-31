import type { ErrorKind } from '#api/errors';
import type { ProjectId } from '#api/ids';

import { defineSeeder } from '../../seeder.ts';
import { check, defineTable, index, integer, sql, text } from '../shared.ts';
import { projects } from '../sources/projects.ts';

/** What the user asked shorts to be made from; the shorts it led to refer back to it. */
export const short_requests = defineTable({
  role: 'internal',
  reason: 'Videos restate study material that is already searchable'
})(
  'short_requests',
  {
    id: text().primaryKey(),
    /** Shorts outlive their project, as other library material does. */
    project_id: integer()
      .$type<ProjectId>()
      .references(() => projects.id, { onDelete: 'set null' }),
    topic: text().notNull(),
    /** The exact study inputs, encoded with their integer ids. */
    inputs: text().notNull(),
    style: text().notNull(),
    sequence: text(),
    /** The event whose workflow run may still publish shorts or a failure. */
    event_id: text().notNull(),
    error_kind: text().$type<ErrorKind>(),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    index('short_requests_created').on(t.created_at),
    index('short_requests_project').on(t.project_id),
    check('short_requests_inputs_check', sql`json_valid(${t.inputs})`)
  ]
);

export const shortRequestsSeeder = defineSeeder(short_requests, {
  references: (reference) => ({ project: reference.optional(projects, { project_id: 'id' }) }),
  values: () => ({ inputs: '[]', style: 'storybook', sequence: null, error_kind: null })
});
