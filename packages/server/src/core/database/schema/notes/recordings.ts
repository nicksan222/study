import type { RecordingId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import { defineTable, index, integer } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from './notes.ts';
import { noteReference } from './shared.ts';

export const recordings = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'recordings',
  {
    id: entityId<RecordingId>(),
    note_id: noteReference(),
    /** Copied audio is a sealed snapshot, independent of the original posting workflow. */
    sealed_at: integer().$type<bigint>(),
    started_at: integer().$type<bigint>().notNull(),
    updated_at: integer().$type<bigint>().notNull()
  },
  (t) => [index('recordings_note_idx').on(t.note_id)]
);

export const recordingsSeeder = defineSeeder(recordings, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' })
  })
});
