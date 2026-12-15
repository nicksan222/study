import type { MessageId, NoteId } from '../../../../api/ids.ts';
import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { messages } from '../notes/messages.ts';
import { notes } from '../notes/notes.ts';

export const assistant_memory = defineTable({
  role: 'internal',
  reason: 'Private note compaction is contextual memory rather than study content.'
})(
  'assistant_memory',
  {
    note_id: integer()
      .$type<NoteId>()
      .primaryKey()
      .references(() => notes.id, { onDelete: 'cascade' }),
    through_message_id: integer()
      .$type<MessageId>()
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    summary: text().notNull(),
    updated_at_ms: integer().$type<bigint>().notNull()
  },
  (t) => [check('assistant_memory_summary_check', sql`length(${t.summary}) BETWEEN 1 AND 16000`)]
);

export const assistantMemorySeeder = defineSeeder(assistant_memory, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    throughMessage: reference.required(messages, { through_message_id: 'id' })
  })
});
