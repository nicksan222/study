/** @file Shared recording row lookups and the guard that keeps captured recordings immutable. */

import type { RecordingId, RecordingPost, RecordingView } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { eq, recording_chunks, sql } from '@study/db';
import type { StoreResources } from '@study/server';

export function notFound(): never {
  throw new StudyError('not_found', 'Recording missing');
}

/** Recording lookups shared by the recording row factories. */
export function makeRecordingLookups({ db }: StoreResources) {
  /** The recording with its stored sample count, if it exists. */
  function recording(id: RecordingId): RecordingView | undefined {
    const row = db.orm.query.recordings.findFirst({ where: { id } }).sync();

    if (!row) return undefined;

    const sum = db.orm
      .select({ samples: sql<bigint>`COALESCE(SUM(length(${recording_chunks.pcm})),0)/2` })
      .from(recording_chunks)
      .where(eq(recording_chunks.recording_id, id))
      .get();

    return {
      id: row.id,
      noteId: row.note_id,
      startedAt: row.started_at,
      updatedAt: row.updated_at,
      samples: sum?.samples ?? 0n
    };
  }

  /** The captured post, or `not_found`. */
  function post(requestId: string): RecordingPost {
    const row =
      db.orm.query.recording_posts.findFirst({ where: { request_id: requestId } }).sync() ??
      notFound();

    return {
      requestId: row.request_id,
      recordingId: row.recording_id,
      noteId: row.note_id,
      sourceId: row.source_id,
      messageId: row.message_id
    };
  }

  /** Throw unless the recording exists, is unsealed, and has not been captured for posting. */
  function assertMutable(id: RecordingId) {
    const row = db.orm.query.recordings.findFirst({ where: { id } }).sync() ?? notFound();

    if (row.sealed_at !== null) throw new StudyError('invalid_input', 'Recording is sealed');

    if (
      db.orm.query.recording_posts
        .findFirst({ where: { recording_id: id }, columns: { request_id: true } })
        .sync()
    )
      throw new StudyError('invalid_input', 'Recording has been captured for posting');
  }

  return { recording, post, assertMutable };
}
