/** @file Copies a merged note's sealed or posted recordings, with their chunks, into the merge target. */

import type { NoteId, RecordingId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { eq, inArray, recording_chunks, recordings } from '@study/db';
import type { StoreResources } from '@study/server';

/** Recording copy row access over one transaction. */
export function makeRecordingCopyRows({ db }: StoreResources) {
  return {
    /** Copy every recording of `noteIds` into `targetNoteId`, sealed; open ones are rejected. */
    copyRecordings({
      noteIds,
      targetNoteId
    }: {
      readonly noteIds: readonly NoteId[];
      readonly targetNoteId: NoteId;
    }) {
      const copies: { originalId: RecordingId; copiedId: RecordingId }[] = [];

      for (const old of db.orm
        .select()
        .from(recordings)
        .where(inArray(recordings.note_id, [...noteIds]))
        .all()) {
        const post = db.orm.query.recording_posts
          .findFirst({ where: { recording_id: old.id }, columns: { message_id: true } })
          .sync();

        if (old.sealed_at === null && !post?.message_id)
          throw new StudyError(
            'invalid_input',
            'Finish or discard recordings before merging notes'
          );

        const { id, ...values } = old;
        const created = db.orm
          .insert(recordings)
          .values({ ...values, note_id: targetNoteId, sealed_at: old.updated_at })
          .returning()
          .get();

        copies.push({ originalId: id, copiedId: created.id });

        for (const { id: _id, ...chunk } of db.orm
          .select()
          .from(recording_chunks)
          .where(eq(recording_chunks.recording_id, id))
          .all())
          db.orm
            .insert(recording_chunks)
            .values({ ...chunk, recording_id: created.id })
            .run();
      }

      return copies;
    }
  };
}
