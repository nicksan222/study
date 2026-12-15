import type { NoteId } from '../../../../api/ids.ts';
import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';

/** Durable content-free deletion barrier; deliberately outlives the note row. */
export const note_deletions = defineTable({ role: 'contributes', entity: 'note' })(
  'note_deletions',
  {
    note_id: integer().$type<NoteId>().primaryKey(),
    operation_id: text().notNull().unique(),
    status: text({ enum: ['pending', 'failed', 'completed'] }).notNull(),
    error_kind: text(),
    attempt: integer().notNull().default(1),
    created_at: integer().$type<bigint>().notNull(),
    completed_at: integer().$type<bigint>()
  },
  (t) => [
    check(
      'note_deletion_state_check',
      sql`${t.attempt} >= 1 AND ${t.status} IN ('pending','failed','completed') AND ((${t.status} = 'completed') = (${t.completed_at} IS NOT NULL)) AND ((${t.status} = 'failed') = (${t.error_kind} IS NOT NULL))`
    )
  ]
);

export const noteDeletionsSeeder = defineSeeder(note_deletions, {
  // A deleted identity stays reserved, so it sits above the identities live notes receive.
  values: () => ({ note_id: 1_000_000n as NoteId })
});
