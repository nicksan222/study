import type { NoteId } from '../../../../api/ids.ts';
import { check, defineTable, integer, sql, text, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from './notes.ts';

/** Captured context has no execution state; replies use the same request identity. */
export const note_run_contexts = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'note_run_contexts',
  {
    request_id: text().primaryKey(),
    note_id: integer()
      .$type<NoteId>()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    intent_key: text().notNull(),
    intent: text().notNull(),
    snapshot: text().notNull()
  },
  (t) => [
    uniqueIndex('note_run_contexts_intent_unique').on(t.note_id, t.intent_key),
    check('note_run_contexts_json', sql`json_valid(${t.snapshot}) AND json_valid(${t.intent})`)
  ]
);

export const noteRunContextsSeeder = defineSeeder(note_run_contexts, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' })
  }),
  values: () => ({ intent: '{}', snapshot: '{}' })
});
