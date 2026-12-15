import type { RecordingId } from '../../../../api/ids.ts';
import { bytes, entityId } from '../../columns.ts';
import { check, defineTable, integer, sql, uniqueIndex } from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { recordings } from './recordings.ts';

export const recording_chunks = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'recording_chunks',
  {
    id: entityId<bigint>(),
    recording_id: integer()
      .$type<RecordingId>()
      .notNull()
      .references((): AnySQLiteColumn => recordings.id, {
        onDelete: 'cascade'
      }),
    ordinal: integer().$type<bigint>().notNull(),
    pcm: bytes().notNull()
  },
  (t) => [
    uniqueIndex('recording_chunks_recording_id_ordinal_unique').on(t.recording_id, t.ordinal),
    check('recording_chunks_check_1', sql`ordinal >= 0`),
    check('recording_chunks_check_2', sql`length(pcm) > 0 AND length(pcm) % 2 = 0`)
  ]
);

export const recordingChunksSeeder = defineSeeder(recording_chunks, {
  references: (reference) => ({
    recording: reference.required(recordings, { recording_id: 'id' })
  }),
  // One silent 16-bit sample.
  values: () => ({ pcm: new Uint8Array(2) })
});
