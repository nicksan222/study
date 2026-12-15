import type { MessageId, NoteId } from '../../../api/ids.ts';
import { check, defineTable, integer, sql, text, uniqueIndex } from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';
import { message_parts } from './notes/message-parts.ts';
import { messages } from './notes/messages.ts';
import { notes } from './notes/notes.ts';
import { sources } from './sources/sources.ts';

// The message ID is historical: deleting a message must not permit a second publication.
export const note_recording_posts = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'note_recording_posts',
  {
    request_id: text().primaryKey(),
    note_id: integer()
      .$type<NoteId>()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    input_hash: text().notNull(),
    message_id: integer().$type<MessageId>().notNull()
  },
  (t) => [
    uniqueIndex('note_recording_posts_message_idx').on(t.message_id),
    check('note_recording_posts_request_check', sql`length(trim(${t.request_id})) > 0`),
    check(
      'note_recording_posts_hash_check',
      sql`length(${t.input_hash}) = 64 AND ${t.input_hash} NOT GLOB '*[^0-9a-f]*'`
    ),
    check('note_recording_posts_message_check', sql`${t.message_id} > 0`)
  ]
);

export const noteRecordingPostsSeeder = defineSeeder(note_recording_posts, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    source: reference.required(
      sources,
      {},
      { claims: true, values: { origin: 'recording', kind: 'audio', mime: 'audio/wav' } }
    ),
    message: reference.required(
      messages,
      { message_id: 'id', note_id: 'note_id' },
      { state: 'active', claims: true, values: { role: 'user', recording_ms: 0n } }
    ),
    part: reference.required(message_parts, {}, { values: { ordinal: 0n } })
  }),
  align: ({ source, message }) => ({
    message: source && { recorded_in: source.id },
    part: source && message && { message_id: message.id, source_id: source.id }
  }),
  values: () => ({ input_hash: 'a'.repeat(64) })
});
