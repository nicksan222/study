import { Injectable } from '@nestjs/common';
import type {
  MessageId,
  NoteId,
  ProjectId,
  RecordingId,
  RecordingPageInput,
  RecordingPost,
  RecordingView,
  SourceId
} from '@study/contracts';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  lt,
  notes,
  recording_chunks,
  recording_posts,
  recordings,
  sql
} from '@study/db';

import type { Transaction } from '../core/database/database.service.ts';

type RecordingRow = typeof recordings.$inferSelect;

type PostRow = typeof recording_posts.$inferSelect;

export interface CapturedPost {
  readonly requestId: string;
  readonly recordingId: RecordingId;
  readonly noteId: NoteId;
  readonly projectId: ProjectId | null;
  readonly name: string;
  readonly wav: Uint8Array;
  readonly durationMs: bigint;
  readonly createdAt: bigint;
}

function pcm(bytes: Uint8Array): typeof recording_chunks.$inferInsert.pcm {
  return bytes as typeof recording_chunks.$inferInsert.pcm;
}

function postOf(row: PostRow): RecordingPost {
  return {
    requestId: row.request_id,
    recordingId: row.recording_id,
    noteId: row.note_id,
    sourceId: row.source_id,
    messageId: row.message_id
  };
}

/** Recording audio chunks and posting receipts; every method runs in the caller's transaction. */
@Injectable()
export class RecordingsRepository {
  noteExists(tx: Transaction, id: NoteId): boolean {
    return tx.orm.select({ id: notes.id }).from(notes).where(eq(notes.id, id)).get() !== undefined;
  }

  row(tx: Transaction, id: RecordingId): RecordingRow | undefined {
    return tx.orm.select().from(recordings).where(eq(recordings.id, id)).get();
  }

  view(tx: Transaction, id: RecordingId): RecordingView | undefined {
    const row = this.row(tx, id);

    if (!row) return undefined;

    const total = tx.orm
      .select({
        samples: sql<bigint>`COALESCE(SUM(length(${recording_chunks.pcm})), 0) / 2`.mapWith(BigInt)
      })
      .from(recording_chunks)
      .where(eq(recording_chunks.recording_id, id))
      .get();

    return {
      id: row.id,
      noteId: row.note_id,
      startedAt: row.started_at,
      updatedAt: row.updated_at,
      samples: total?.samples ?? 0n
    };
  }

  /** Open recordings that have not been posted to a note, newest first. */
  openIds(tx: Transaction, { limit, before }: RecordingPageInput): RecordingId[] {
    return tx.orm
      .select({ id: recordings.id })
      .from(recordings)
      .where(
        and(
          sql`${recordings.sealed_at} IS NULL`,
          before === undefined ? undefined : lt(recordings.id, before),
          sql`NOT EXISTS (SELECT 1 FROM ${recording_posts} WHERE ${recording_posts.recording_id} = ${recordings.id} AND ${recording_posts.message_id} IS NOT NULL)`
        )
      )
      .orderBy(desc(recordings.id))
      .limit(limit)
      .all()
      .map(({ id }) => id);
  }

  create(tx: Transaction, noteId: NoteId, at: bigint): RecordingId {
    return tx.orm
      .insert(recordings)
      .values({ note_id: noteId, started_at: at, updated_at: at })
      .returning({ id: recordings.id })
      .get().id;
  }

  appendChunk(tx: Transaction, id: RecordingId, bytes: Uint8Array, at: bigint): void {
    const last = tx.orm
      .select({ ordinal: recording_chunks.ordinal })
      .from(recording_chunks)
      .where(eq(recording_chunks.recording_id, id))
      .orderBy(desc(recording_chunks.ordinal))
      .limit(1)
      .get();

    tx.orm
      .insert(recording_chunks)
      .values({ recording_id: id, ordinal: last ? last.ordinal + 1n : 0n, pcm: pcm(bytes) })
      .run();
    tx.orm.update(recordings).set({ updated_at: at }).where(eq(recordings.id, id)).run();
  }

  chunks(tx: Transaction, id: RecordingId): Uint8Array[] {
    return tx.orm
      .select({ pcm: recording_chunks.pcm })
      .from(recording_chunks)
      .where(eq(recording_chunks.recording_id, id))
      .orderBy(asc(recording_chunks.ordinal))
      .all()
      .map((row) => new Uint8Array(row.pcm));
  }

  delete(tx: Transaction, id: RecordingId): boolean {
    return tx.orm.delete(recordings).where(eq(recordings.id, id)).returning().all().length > 0;
  }

  postRow(tx: Transaction, requestId: string): PostRow | undefined {
    return tx.orm
      .select()
      .from(recording_posts)
      .where(eq(recording_posts.request_id, requestId))
      .get();
  }

  postOf(tx: Transaction, requestId: string): RecordingPost | undefined {
    const row = this.postRow(tx, requestId);

    return row && postOf(row);
  }

  postForRecording(tx: Transaction, id: RecordingId): PostRow | undefined {
    return tx.orm.select().from(recording_posts).where(eq(recording_posts.recording_id, id)).get();
  }

  capture(tx: Transaction, post: CapturedPost): void {
    tx.orm
      .insert(recording_posts)
      .values({
        request_id: post.requestId,
        recording_id: post.recordingId,
        note_id: post.noteId,
        project_id: post.projectId,
        name: post.name,
        wav: post.wav as PostRow['wav'],
        duration_ms: post.durationMs,
        created_at: post.createdAt
      })
      .run();
  }

  finish(tx: Transaction, requestId: string, sourceId: SourceId, messageId: MessageId): void {
    tx.orm
      .update(recording_posts)
      .set({ source_id: sourceId, message_id: messageId })
      .where(eq(recording_posts.request_id, requestId))
      .run();
  }

  recordingsOf(tx: Transaction, noteIds: readonly NoteId[]): RecordingRow[] {
    return tx.orm
      .select()
      .from(recordings)
      .where(inArray(recordings.note_id, [...noteIds]))
      .orderBy(asc(recordings.id))
      .all();
  }

  /** A sealed copy of `original` and its audio under `noteId`. */
  copy(tx: Transaction, original: RecordingRow, noteId: NoteId): RecordingId {
    const { id: _id, ...values } = original;
    const copied = tx.orm
      .insert(recordings)
      .values({ ...values, note_id: noteId, sealed_at: original.updated_at })
      .returning({ id: recordings.id })
      .get().id;

    for (const { id: _chunk, ...chunk } of tx.orm
      .select()
      .from(recording_chunks)
      .where(eq(recording_chunks.recording_id, original.id))
      .all())
      tx.orm
        .insert(recording_chunks)
        .values({ ...chunk, recording_id: copied })
        .run();

    return copied;
  }
}
