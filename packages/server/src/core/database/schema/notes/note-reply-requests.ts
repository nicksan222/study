import type { NoteId, VersionId } from '../../../../api/ids.ts';
import { check, defineTable, integer, sql, text, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { message_versions } from './message-versions.ts';
import { notes } from './notes.ts';

export const note_reply_requests = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'note_reply_requests',
  {
    request_id: text().primaryKey(),
    note_id: integer()
      .$type<NoteId>()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    version_id: integer()
      .$type<VersionId>()
      .notNull()
      .references(() => message_versions.id, { onDelete: 'cascade' }),
    snapshot: text().notNull()
  },
  (t) => [
    uniqueIndex('note_reply_requests_version_idx').on(t.version_id),
    check('note_reply_requests_snapshot_json', sql`json_valid(${t.snapshot})`)
  ]
);

export const noteReplyRequestsSeeder = defineSeeder(note_reply_requests, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    version: reference.required(message_versions, { version_id: 'id' })
  }),
  values: () => ({ snapshot: '{}' })
});
