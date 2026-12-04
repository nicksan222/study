/** @file Reads, creates, appends to and deletes open recordings. */

import type {
  AppendRecordingInput,
  NoteId,
  RecordingId,
  RecordingPageInput
} from '@study/contracts';
import { StudyError } from '@study/contracts';
import { and, desc, eq, lt, recording_chunks, recordings, sql } from '@study/db';
import { unixSeconds } from '@study/server';
import type { StoreResources } from '@study/server';

import { MAX_RECORDING_SAMPLES } from '#server/features/recordings/codecs/audio';

import { makeRecordingLookups, notFound } from './rows.ts';

/** Recording row access over one transaction. */
export function makeRecordingRows(resources: StoreResources) {
  const { db, timestampClock } = resources;
  const { recording, assertMutable } = makeRecordingLookups(resources);

  return {
    /** The recording, or `not_found`. */
    recording(id: RecordingId) {
      return recording(id) ?? notFound();
    },

    /** Open, unposted recordings, newest first; `next` is set only when older ones remain. */
    recordings({ limit, before }: RecordingPageInput) {
      const ids = db.orm
        .select({ id: recordings.id })
        .from(recordings)
        .where(
          and(
            sql`${recordings.sealed_at} IS NULL`,
            before === undefined ? undefined : lt(recordings.id, before),
            sql`NOT EXISTS (SELECT 1 FROM recording_posts p WHERE p.recording_id = ${recordings.id} AND p.message_id IS NOT NULL)`
          )
        )
        .orderBy(desc(recordings.id))
        .limit(limit + 1)
        .all();
      const items = ids.slice(0, limit).map(({ id }) => recording(id) ?? notFound());

      return { items, next: ids.length > limit ? items.at(-1)!.id : null };
    },

    createRecording(note: NoteId) {
      if (!db.orm.query.notes.findFirst({ where: { id: note }, columns: { id: true } }).sync())
        notFound();

      const at = unixSeconds(timestampClock);
      const row = db.orm
        .insert(recordings)
        .values({ note_id: note, started_at: at, updated_at: at })
        .returning()
        .get();

      return recording(row.id) ?? notFound();
    },

    appendRecording({ id, samples }: AppendRecordingInput) {
      assertMutable(id);
      const current = recording(id) ?? notFound();

      if (current.samples + BigInt(samples.length) > BigInt(MAX_RECORDING_SAMPLES))
        throw new StudyError('invalid_input', 'Recording is too large');

      const last = db.orm.query.recording_chunks
        .findFirst({
          where: { recording_id: id },
          columns: { ordinal: true },
          orderBy: { ordinal: 'desc' }
        })
        .sync();
      const pcm = Buffer.alloc(samples.length * 2);

      samples.forEach((sample, i) => pcm.writeInt16LE(sample, i * 2));
      db.orm
        .insert(recording_chunks)
        .values({ recording_id: id, ordinal: last ? last.ordinal + 1n : 0n, pcm })
        .run();
      db.orm
        .update(recordings)
        .set({ updated_at: unixSeconds(timestampClock) })
        .where(eq(recordings.id, id))
        .run();
    },

    /** Whether an open recording was deleted; captured or sealed recordings are rejected. */
    deleteRecording(id: RecordingId) {
      if (!recording(id)) return false;

      assertMutable(id);

      return db.orm.delete(recordings).where(eq(recordings.id, id)).run().changes !== 0;
    }
  };
}
