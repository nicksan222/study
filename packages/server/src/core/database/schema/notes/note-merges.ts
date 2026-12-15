import { check, defineTable, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from './notes.ts';
import { noteReference } from './shared.ts';

/** A committed manual merge can be recovered after a lost RPC response. */
export const note_merges = defineTable({
  role: 'internal',
  reason: 'Idempotent manual note merge receipts'
})(
  'note_merges',
  {
    intent_key: text().primaryKey(),
    note_ids: text().notNull(),
    note_id: noteReference()
  },
  (t) => [check('note_merges_ids_json', sql`json_valid(${t.note_ids})`)]
);

export const noteMergesSeeder = defineSeeder(note_merges, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' })
  }),
  values: (rows) => ({ note_ids: JSON.stringify([String(rows.note.id)]) })
});
