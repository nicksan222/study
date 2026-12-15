import type { MessageId, NoteId, ProjectId, RecordingId, SourceId } from '../../../api/ids.ts';
import { bytes } from '../columns.ts';
import { check, defineTable, integer, sql, text, uniqueIndex } from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';
import { notes } from './notes/notes.ts';
import { recordings } from './notes/recordings.ts';
import { projects } from './sources/projects.ts';

/** Immutable recording input and a durable publication receipt; execution belongs to Workflow. */
export const recording_posts = defineTable({ role: 'contributes', entity: 'source' })(
  'recording_posts',
  {
    request_id: text().primaryKey(),
    recording_id: integer()
      .$type<RecordingId>()
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    note_id: integer()
      .$type<NoteId>()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    project_id: integer()
      .$type<ProjectId>()
      .references(() => projects.id, { onDelete: 'set null' }),
    name: text().notNull(),
    wav: bytes().notNull(),
    duration_ms: integer().$type<bigint>().notNull(),
    source_id: integer().$type<SourceId>(),
    message_id: integer().$type<MessageId>(),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    uniqueIndex('recording_posts_recording_unique').on(t.recording_id),
    check('recording_posts_request_check', sql`length(trim(${t.request_id})) > 0`),
    check('recording_posts_name_check', sql`length(trim(${t.name})) BETWEEN 1 AND 255`),
    check('recording_posts_wav_check', sql`length(${t.wav}) BETWEEN 46 AND 115200044`),
    check('recording_posts_duration_check', sql`${t.duration_ms} BETWEEN 0 AND 3600000`),
    check(
      'recording_posts_result_pair_check',
      sql`(${t.source_id} IS NULL) = (${t.message_id} IS NULL)`
    )
  ]
);

/** The shortest WAV the post accepts: a header and one silent sample, lasting 0 ms. */
const silence = new Uint8Array(46);

export const recordingPostsSeeder = defineSeeder(recording_posts, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    recording: reference.required(recordings, { recording_id: 'id', note_id: 'note_id' }),
    project: reference.optional(projects, { project_id: 'id' })
  }),
  values: () => ({ wav: silence, duration_ms: 0n, source_id: null, message_id: null })
});
