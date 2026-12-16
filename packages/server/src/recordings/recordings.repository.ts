import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  lt,
  notes,
  pageById,
  recording_chunks,
  recording_posts,
  recordings,
  sql
} from '#core/database/index';

import type { MessageId, NoteId, RecordingId, SourceId } from '../api/ids.ts';
import type { RecordingPage, RecordingPageInput } from './dto/recording-page.dto.ts';
import type { RecordingPost, RecordingView } from './entities/recording.entity.ts';
import type { RecordingRow, PostRow, CapturedPost } from './recordings.repository.types.ts';

const recordingView = {
  id: recordings.id,
  noteId: recordings.note_id,
  startedAt: recordings.started_at,
  updatedAt: recordings.updated_at,
  samples: sql<bigint>`(
    SELECT COALESCE(SUM(length(${recording_chunks.pcm})), 0) / 2
    FROM ${recording_chunks}
    WHERE ${recording_chunks.recording_id} = ${recordings}.${sql.identifier(recordings.id.name)}
  )`.mapWith(BigInt)
};

const postMetadata = {
  requestId: recording_posts.request_id,
  recordingId: recording_posts.recording_id,
  noteId: recording_posts.note_id,
  sourceId: recording_posts.source_id,
  messageId: recording_posts.message_id
};

/** Recording audio chunks and posting receipts; every method runs in the caller's transaction. */
@Injectable()
export class RecordingsRepository {
  async noteExists(tx: Transaction, id: NoteId): Promise<boolean> {
    return (
      (await tx.orm.select({ id: notes.id }).from(notes).where(eq(notes.id, id)).get()) !==
      undefined
    );
  }

  async row(tx: Transaction, id: RecordingId): Promise<RecordingRow | undefined> {
    return tx.orm.select().from(recordings).where(eq(recordings.id, id)).get();
  }

  async view(tx: Transaction, id: RecordingId): Promise<RecordingView | undefined> {
    return tx.orm.select(recordingView).from(recordings).where(eq(recordings.id, id)).get();
  }

  /** Open recordings that have not been posted to a note, newest first. */
  async listOpen(tx: Transaction, { limit, before }: RecordingPageInput): Promise<RecordingPage> {
    const rows = await tx.orm
      .select(recordingView)
      .from(recordings)
      .where(
        and(
          sql`${recordings.sealed_at} IS NULL`,
          before === undefined ? undefined : lt(recordings.id, before),
          sql`NOT EXISTS (SELECT 1 FROM ${recording_posts} WHERE ${recording_posts.recording_id} = ${recordings.id} AND ${recording_posts.message_id} IS NOT NULL)`
        )
      )
      .orderBy(desc(recordings.id))
      .limit(limit + 1)
      .all();

    return pageById(rows, limit);
  }

  async create(tx: Transaction, noteId: NoteId, at: bigint): Promise<RecordingId> {
    return (
      await tx.orm
        .insert(recordings)
        .values({ note_id: noteId, started_at: at, updated_at: at })
        .returning({ id: recordings.id })
        .get()
    ).id;
  }

  async appendChunk(
    tx: Transaction,
    id: RecordingId,
    bytes: Uint8Array,
    at: bigint
  ): Promise<void> {
    const last = await tx.orm
      .select({ ordinal: recording_chunks.ordinal })
      .from(recording_chunks)
      .where(eq(recording_chunks.recording_id, id))
      .orderBy(desc(recording_chunks.ordinal))
      .limit(1)
      .get();

    await tx.orm
      .insert(recording_chunks)
      .values({ recording_id: id, ordinal: last ? last.ordinal + 1n : 0n, pcm: bytes })
      .run();
    await tx.orm.update(recordings).set({ updated_at: at }).where(eq(recordings.id, id)).run();
  }

  async chunks(tx: Transaction, id: RecordingId): Promise<Uint8Array[]> {
    return (
      await tx.orm
        .select({ pcm: recording_chunks.pcm })
        .from(recording_chunks)
        .where(eq(recording_chunks.recording_id, id))
        .orderBy(asc(recording_chunks.ordinal))
        .all()
    ).map((row) => row.pcm);
  }

  async delete(tx: Transaction, id: RecordingId): Promise<boolean> {
    return (
      (await tx.orm.delete(recordings).where(eq(recordings.id, id)).returning().all()).length > 0
    );
  }

  async postSnapshot(tx: Transaction, requestId: string) {
    return tx.orm
      .select({
        ...postMetadata,
        projectId: recording_posts.project_id,
        name: recording_posts.name,
        bytes: recording_posts.wav,
        durationMs: recording_posts.duration_ms
      })
      .from(recording_posts)
      .where(eq(recording_posts.request_id, requestId))
      .get();
  }

  async postOf(tx: Transaction, requestId: string): Promise<RecordingPost | undefined> {
    return tx.orm
      .select(postMetadata)
      .from(recording_posts)
      .where(eq(recording_posts.request_id, requestId))
      .get();
  }

  async postForRecording(
    tx: Transaction,
    id: RecordingId
  ): Promise<(RecordingPost & { name: string }) | undefined> {
    return tx.orm
      .select({ ...postMetadata, name: recording_posts.name })
      .from(recording_posts)
      .where(eq(recording_posts.recording_id, id))
      .get();
  }

  async capture(tx: Transaction, post: CapturedPost): Promise<void> {
    await tx.orm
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

  async finish(
    tx: Transaction,
    requestId: string,
    sourceId: SourceId,
    messageId: MessageId
  ): Promise<void> {
    await tx.orm
      .update(recording_posts)
      .set({ source_id: sourceId, message_id: messageId })
      .where(eq(recording_posts.request_id, requestId))
      .run();
  }

  async recordingsOf(tx: Transaction, noteIds: readonly NoteId[]): Promise<RecordingRow[]> {
    return tx.orm
      .select()
      .from(recordings)
      .where(inArray(recordings.note_id, [...noteIds]))
      .orderBy(asc(recordings.id))
      .all();
  }

  /** A sealed copy of `original` and its audio under `noteId`. */
  async copy(tx: Transaction, original: RecordingRow, noteId: NoteId): Promise<RecordingId> {
    const { id: _id, ...values } = original;
    const copied = (
      await tx.orm
        .insert(recordings)
        .values({ ...values, note_id: noteId, sealed_at: original.updated_at })
        .returning({ id: recordings.id })
        .get()
    ).id;

    for (const { id: _chunk, ...chunk } of await tx.orm
      .select()
      .from(recording_chunks)
      .where(eq(recording_chunks.recording_id, original.id))
      .all())
      await tx.orm
        .insert(recording_chunks)
        .values({ ...chunk, recording_id: copied })
        .run();

    return copied;
  }
}
