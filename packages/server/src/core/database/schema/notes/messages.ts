import type { MessageId, PartId, RecordingId, SourceId, VersionId } from '../../../../api/ids.ts';
import { messageFormats } from '../../../../notes/entities/note-mode.entity.ts';
import { entityId } from '../../columns.ts';
import {
  check,
  defineTable,
  index,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { codes_message_role } from '../codes/codes-message-role.ts';
import { sources } from '../sources/sources.ts';
import { message_parts } from './message-parts.ts';
import { message_versions } from './message-versions.ts';
import { notes } from './notes.ts';
import { recordings } from './recordings.ts';
import { noteReference } from './shared.ts';

export const messages = defineTable({
  role: 'entity',
  projection: 'feature',
  kind: 'message',
  description: 'Completed active note messages'
})(
  'messages',
  {
    id: entityId<MessageId>(),
    note_id: noteReference(),
    archived_at: integer().$type<bigint>(),
    capture_key: text(),
    format: text({ enum: messageFormats }).notNull().default('text'),
    description: text(),
    question_kind: text({ enum: ['note', 'question', 'undetermined'] }),
    question_origin: text({ enum: ['automatic', 'manual'] }),
    question_version_id: integer().$type<VersionId>(),
    role: text({ enum: codes_message_role.code.enumValues })
      .notNull()
      .references((): AnySQLiteColumn => codes_message_role.code, {
        onDelete: 'no action'
      }),
    reply_to: integer()
      .$type<MessageId>()
      .references((): AnySQLiteColumn => messages.id, { onDelete: 'cascade' }),
    thread_root: integer()
      .$type<PartId>()
      .references((): AnySQLiteColumn => message_parts.id, {
        onDelete: 'cascade'
      }),
    recording_ms: integer().$type<bigint>(),
    recording_id: integer()
      .$type<RecordingId>()
      .references((): AnySQLiteColumn => recordings.id, {
        onDelete: 'set null'
      }),
    recorded_in: integer()
      .$type<SourceId>()
      .references((): AnySQLiteColumn => sources.id, { onDelete: 'set null' }),
    active_version_id: integer()
      .$type<VersionId>()
      .references((): AnySQLiteColumn => message_versions.id, {
        onDelete: 'set null'
      }),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    index('messages_thread_idx')
      .on(t.thread_root, t.id)
      .where(sql`thread_root IS NOT NULL`),
    uniqueIndex('messages_note_capture_key_unique').on(t.note_id, t.capture_key),
    index('messages_note_idx').on(t.note_id, t.id),
    index('messages_recording_idx')
      .on(t.recording_id)
      .where(sql`recording_id IS NOT NULL`),
    index('messages_active_version_idx')
      .on(t.active_version_id)
      .where(sql`active_version_id IS NOT NULL`),
    check('messages_check_1', sql`recording_ms IS NULL OR recording_ms >= 0`),
    check('messages_check_2', sql`(reply_to IS NULL) OR (role = 'assistant')`),
    check('messages_check_3', sql`recording_id IS NULL OR recording_ms IS NOT NULL`)
  ]
);

export const messagesSeeder = defineSeeder(messages, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    replyTo: reference.optional(messages, { reply_to: 'id' }),
    threadRoot: reference.optional(message_parts, { thread_root: 'id' }),
    recording: reference.optional(recordings, { recording_id: 'id' }),
    recordedIn: reference.optional(sources, { recorded_in: 'id' }),
    activeVersion: reference.optional(message_versions, { active_version_id: 'id' })
  }),
  states: {
    active: {
      set: {
        active_version_id: sql`(SELECT max(v.id) FROM message_versions v WHERE v.message_id = messages.id)`
      }
    }
  }
});
