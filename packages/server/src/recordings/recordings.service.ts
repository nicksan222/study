import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';

import type { NoteId, RecordingId } from '../api/ids.ts';
import { encodePcm, encodeRecordingWav, MAX_RECORDING_SAMPLES } from './codecs/audio.codec.ts';
import type {
  AppendRecordingInput,
  PostRecordingInput,
  RecordingPostInput
} from './dto/recording-inputs.dto.ts';
import type { RecordingPage, RecordingPageInput } from './dto/recording-page.dto.ts';
import type { RecordingPost, RecordingView } from './entities/recording.entity.ts';
import * as featureErrors from './errors.ts';
import { RecordingsRepository } from './recordings.repository.ts';
import type {
  RecordingPostSnapshot,
  FinishRecordingPostInput,
  CopyRecordingsInput,
  RecordingCopy
} from './recordings.service.types.ts';

const changes = ['recordings'] as const;

/**
 * Captures dictated audio for a note. Posting freezes a recording as a WAV receipt, and the
 * posting workflow imports it as a source and attaches it to the note.
 */
@Injectable()
export class RecordingsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: RecordingsRepository,
    private readonly outbox: OutboxService,
    private readonly clock: Clock
  ) {}

  async create(noteId: NoteId): Promise<RecordingView> {
    return this.database.transaction(changes, async (tx) => {
      if (!(await this.repository.noteExists(tx, noteId))) throw featureErrors.notFound();

      const id = await this.repository.create(tx, noteId, this.clock.unixSeconds());

      return this.required(await this.repository.view(tx, id));
    });
  }

  async append({ id, samples }: AppendRecordingInput): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      const current = await this.mutable(tx, id);

      if (current.samples + BigInt(samples.length) > BigInt(MAX_RECORDING_SAMPLES))
        throw featureErrors.invalidInput('Recording is too large');

      await this.repository.appendChunk(tx, id, encodePcm(samples), this.clock.unixSeconds());
    });
  }

  async get(id: RecordingId): Promise<RecordingView> {
    return this.database.read(async (tx) => this.required(await this.repository.view(tx, id)));
  }

  /** Recordings still open for dictation, newest first. */
  list(input: RecordingPageInput): Promise<RecordingPage> {
    return this.database.read((tx) => this.repository.listOpen(tx, input));
  }

  async delete(id: RecordingId): Promise<boolean> {
    return this.database.transaction(changes, async (tx) => {
      if (!(await this.repository.row(tx, id))) return false;

      await this.mutable(tx, id);

      return this.repository.delete(tx, id);
    });
  }

  async recordingPost({ requestId }: RecordingPostInput): Promise<RecordingPost> {
    return this.database.read(async (tx) =>
      this.required(await this.repository.postOf(tx, requestId))
    );
  }

  /**
   * Freezes the recording and requests its publication. Posting the same recording again with
   * the same name returns the original post.
   */
  async postRecording(input: PostRecordingInput): Promise<RecordingPost> {
    const name = input.name.trim();

    return this.database.transaction(changes, async (tx) => {
      const recording = this.required(await this.repository.view(tx, input.recording));

      if (recording.noteId !== input.note)
        throw featureErrors.invalidInput('Recording belongs to another note');

      const existing = await this.repository.postForRecording(tx, input.recording);

      if (existing) {
        const { name: capturedName, ...post } = existing;

        if (capturedName !== name)
          throw featureErrors.invalidInput('Recording post differs from captured intent');

        return post;
      }

      await this.mutable(tx, input.recording);
      const requestId = crypto.randomUUID();

      await this.repository.capture(tx, {
        requestId,
        recordingId: input.recording,
        noteId: input.note,
        projectId: null,
        name,
        wav: encodeRecordingWav(await this.repository.chunks(tx, input.recording)),
        durationMs: BigInt(Math.round(Number(recording.samples) / 16)),
        createdAt: this.clock.unixSeconds()
      });
      await this.outbox.emit(tx, {
        type: 'RecordingPostRequested',
        eventId: requestId,
        requestId,
        recordingId: input.recording,
        noteId: input.note,
        projectId: null,
        causationId: null,
        correlationId: requestId,
        inputVersion: 1,
        depth: 0
      });

      return this.required(await this.repository.postOf(tx, requestId));
    });
  }

  async recordingPostSnapshot({ requestId }: RecordingPostInput): Promise<RecordingPostSnapshot> {
    return this.database.read(async (tx) => {
      const post = this.required(await this.repository.postSnapshot(tx, requestId));

      await this.requirePostNote(tx, post.noteId);

      return { ...post, durationMs: Number(post.durationMs) };
    });
  }

  /** Records where the post landed; a repeat with the same result is accepted. */
  async finishRecordingPost(input: FinishRecordingPostInput): Promise<RecordingPost> {
    return this.database.transaction(changes, async (tx) => {
      const current = this.required(await this.repository.postOf(tx, input.requestId));

      await this.requirePostNote(tx, current.noteId);

      if (current.messageId !== null) {
        if (current.messageId !== input.messageId || current.sourceId !== input.sourceId)
          throw featureErrors.invalidInput('Recording result differs');
      } else await this.repository.finish(tx, input.requestId, input.sourceId, input.messageId);

      return this.required(await this.repository.postOf(tx, input.requestId));
    });
  }

  /** Copies the recordings of merged notes to `targetNoteId` as sealed snapshots. */
  async copyNotes(
    tx: Transaction,
    { noteIds, targetNoteId }: CopyRecordingsInput
  ): Promise<RecordingCopy[]> {
    return await Array.fromAsync(
      await this.repository.recordingsOf(tx, noteIds),
      async (original) => {
        const post = await this.repository.postForRecording(tx, original.id);

        if (original.sealed_at === null && post?.messageId == null)
          throw featureErrors.invalidInput('Finish or discard recordings before merging notes');

        return {
          originalId: original.id,
          copiedId: await this.repository.copy(tx, original, targetNoteId)
        };
      }
    );
  }

  private async requirePostNote(tx: Transaction, noteId: NoteId): Promise<void> {
    if (!(await this.repository.noteExists(tx, noteId)))
      throw featureErrors.invalidInput('Recording note is unavailable');
  }

  /** A recording that can still change: not sealed by a merge and not captured for posting. */
  private async mutable(tx: Transaction, id: RecordingId): Promise<RecordingView> {
    const row = this.required(await this.repository.row(tx, id));

    if (row.sealed_at !== null) throw featureErrors.invalidInput('Recording is sealed');

    if (await this.repository.postForRecording(tx, id))
      throw featureErrors.invalidInput('Recording has been captured for posting');

    return this.required(await this.repository.view(tx, id));
  }

  private required<T>(value: T | undefined): T {
    if (value === undefined) throw featureErrors.notFound();

    return value;
  }
}
