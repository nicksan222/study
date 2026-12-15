import type { NoteId } from '../../../../api/ids.ts';
import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { note_deletions } from './note-deletions.ts';

export const note_deletion_correlations = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})('note_deletion_correlations', {
  correlation_id: text().primaryKey(),
  note_id: integer()
    .$type<NoteId>()
    .notNull()
    .references(() => note_deletions.note_id)
});

export const noteDeletionCorrelationsSeeder = defineSeeder(note_deletion_correlations, {
  references: (reference) => ({
    note: reference.required(note_deletions, { note_id: 'note_id' })
  })
});
