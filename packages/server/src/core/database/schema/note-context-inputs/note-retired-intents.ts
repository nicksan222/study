import type { NoteId } from '../../../../api/ids.ts';
import { defineTable, integer, primaryKey, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { note_run_contexts } from '../notes/note-run-contexts.ts';

/** Content-free consumed intent identities prevent recapture after private content retirement. */
export const note_retired_intents = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'note_retired_intents',
  {
    note_id: integer().$type<NoteId>().notNull(),
    intent_key: text().notNull(),
    request_id: text().notNull().unique(),
    reason: text({ enum: ['note_deleted', 'input_retired'] }).notNull()
  },
  (t) => [primaryKey({ columns: [t.note_id, t.intent_key] })]
);

export const noteRetiredIntentsSeeder = defineSeeder(note_retired_intents, {
  references: (reference) => ({
    context: reference.required(note_run_contexts, {
      request_id: 'request_id',
      note_id: 'note_id',
      intent_key: 'intent_key'
    })
  })
});
