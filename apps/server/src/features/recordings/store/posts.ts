/** @file Captures recordings for posting, snapshots the captured WAV, and records the posted result. */

import type {
  MessageId,
  PostRecordingInput,
  ProjectId,
  RecordingPost,
  SourceId
} from '@study/contracts';
import { StudyError } from '@study/contracts';
import { asc, eq, recording_chunks, recording_posts } from '@study/db';
import { unixSeconds } from '@study/server';
import type { StoreResources } from '@study/server';

import { encodeRecordingWav } from '#server/features/recordings/codecs/audio';

import { makeRecordingLookups, notFound } from './rows.ts';

/** The posted source and message that complete a captured recording post. */
export type FinishRecordingPostInput = {
  readonly requestId: string;
  readonly sourceId: SourceId;
  readonly messageId: MessageId;
};

/** A captured post with the WAV and placement its publication imports. */
export type RecordingPostSnapshot = RecordingPost & {
  readonly projectId: ProjectId | null;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly durationMs: number;
};

/** Recording post row access over one transaction. */
export function makeRecordingPostRows(resources: StoreResources) {
  const { db, timestampClock } = resources;
  const { recording, post, assertMutable } = makeRecordingLookups(resources);

  return {
    /** The captured post, or `not_found`. */
    recordingPost(requestId: string) {
      return post(requestId);
    },

    /** The captured post with its WAV; its note must still exist. */
    recordingPostSnapshot(requestId: string): RecordingPostSnapshot {
      const row =
        db.orm.query.recording_posts.findFirst({ where: { request_id: requestId } }).sync() ??
        notFound();

      if (
        !db.orm.query.notes.findFirst({ where: { id: row.note_id }, columns: { id: true } }).sync()
      )
        throw new StudyError('invalid_input', 'Recording note is unavailable');

      return {
        ...post(requestId),
        projectId: row.project_id,
        name: row.name,
        bytes: new Uint8Array(row.wav),
        durationMs: Number(row.duration_ms)
      };
    },

    /** Capture the recording's WAV under `requestId`, or return the post already captured. */
    captureRecordingPost(input: PostRecordingInput & { readonly requestId: string }) {
      const record = recording(input.recording) ?? notFound();

      if (record.noteId !== input.note)
        throw new StudyError('invalid_input', 'Recording belongs to another note');

      const existing = db.orm.query.recording_posts
        .findFirst({ where: { recording_id: input.recording } })
        .sync();

      if (existing) {
        if (existing.name !== input.name.trim())
          throw new StudyError('invalid_input', 'Recording post differs from captured intent');

        return post(existing.request_id);
      }

      assertMutable(input.recording);

      if (
        !db.orm.query.notes.findFirst({ where: { id: input.note }, columns: { id: true } }).sync()
      )
        notFound();

      const chunks = db.orm
        .select({ pcm: recording_chunks.pcm })
        .from(recording_chunks)
        .where(eq(recording_chunks.recording_id, input.recording))
        .orderBy(asc(recording_chunks.ordinal))
        .all();
      const wav = encodeRecordingWav(chunks.map(({ pcm }) => pcm));

      db.orm
        .insert(recording_posts)
        .values({
          request_id: input.requestId,
          recording_id: input.recording,
          note_id: input.note,
          project_id: null,
          name: input.name.trim(),
          wav: Buffer.from(wav),
          duration_ms: BigInt(Math.round(Number(record.samples) / 16)),
          created_at: unixSeconds(timestampClock)
        })
        .run();

      return post(input.requestId);
    },

    /** Record the posted source and message once; a different result is rejected. */
    finishRecordingPost({ requestId, sourceId, messageId }: FinishRecordingPostInput) {
      const current = post(requestId);

      if (current.messageId !== null) {
        if (current.messageId !== messageId || current.sourceId !== sourceId)
          throw new StudyError('invalid_input', 'Recording result differs');

        return current;
      }

      db.orm
        .update(recording_posts)
        .set({ source_id: sourceId, message_id: messageId })
        .where(eq(recording_posts.request_id, requestId))
        .run();

      return post(requestId);
    }
  };
}
