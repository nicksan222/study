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

  create(noteId: NoteId): RecordingView {
    return this.database.transaction(changes, (tx) => {
      if (!this.repository.noteExists(tx, noteId)) throw featureErrors.notFound();

      const id = this.repository.create(tx, noteId, this.clock.unixSeconds());

      return this.required(this.repository.view(tx, id));
    });
  }

  append({ id, samples }: AppendRecordingInput): void {
    this.database.transaction(changes, (tx) => {
      const current = this.mutable(tx, id);

      if (current.samples + BigInt(samples.length) > BigInt(MAX_RECORDING_SAMPLES))
        throw featureErrors.invalidInput('Recording is too large');

      this.repository.appendChunk(tx, id, encodePcm(samples), this.clock.unixSeconds());
    });
  }

  get(id: RecordingId): RecordingView {
    return this.database.read((tx) => this.required(this.repository.view(tx, id)));
  }

  /** Recordings still open for dictation, newest first. */
  list(input: RecordingPageInput): RecordingPage {
    return this.database.read((tx) => this.repository.listOpen(tx, input));
  }

  delete(id: RecordingId): boolean {
    return this.database.transaction(changes, (tx) => {
      if (!this.repository.row(tx, id)) return false;

      this.mutable(tx, id);

      return this.repository.delete(tx, id);
    });
  }

  recordingPost({ requestId }: RecordingPostInput): RecordingPost {
    return this.database.read((tx) => this.required(this.repository.postOf(tx, requestId)));
  }

  /**
   * Freezes the recording and requests its publication. Posting the same recording again with
   * the same name returns the original post.
   */
  postRecording(input: PostRecordingInput): RecordingPost {
    const name = input.name.trim();

    return this.database.transaction(changes, (tx) => {
      const recording = this.required(this.repository.view(tx, input.recording));

      if (recording.noteId !== input.note)
        throw featureErrors.invalidInput('Recording belongs to another note');

      const existing = this.repository.postForRecording(tx, input.recording);

      if (existing) {
        const { name: capturedName, ...post } = existing;

        if (capturedName !== name)
          throw featureErrors.invalidInput('Recording post differs from captured intent');

        return post;
      }

      this.mutable(tx, input.recording);
      const requestId = crypto.randomUUID();

      this.repository.capture(tx, {
        requestId,
        recordingId: input.recording,
        noteId: input.note,
        projectId: null,
        name,
        wav: encodeRecordingWav(this.repository.chunks(tx, input.recording)),
        durationMs: BigInt(Math.round(Number(recording.samples) / 16)),
        createdAt: this.clock.unixSeconds()
      });
      this.outbox.emit(tx, {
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

      return this.required(this.repository.postOf(tx, requestId));
    });
  }

  recordingPostSnapshot({ requestId }: RecordingPostInput): RecordingPostSnapshot {
    return this.database.read((tx) => {
      const post = this.required(this.repository.postSnapshot(tx, requestId));

      this.requirePostNote(tx, post.noteId);

      return { ...post, durationMs: Number(post.durationMs) };
    });
  }

  /** Records where the post landed; a repeat with the same result is accepted. */
  finishRecordingPost(input: FinishRecordingPostInput): RecordingPost {
    return this.database.transaction(changes, (tx) => {
      const current = this.required(this.repository.postOf(tx, input.requestId));

      this.requirePostNote(tx, current.noteId);

      if (current.messageId !== null) {
        if (current.messageId !== input.messageId || current.sourceId !== input.sourceId)
          throw featureErrors.invalidInput('Recording result differs');
      } else this.repository.finish(tx, input.requestId, input.sourceId, input.messageId);

      return this.required(this.repository.postOf(tx, input.requestId));
    });
  }

  /** Copies the recordings of merged notes to `targetNoteId` as sealed snapshots. */
  copyNotes(tx: Transaction, { noteIds, targetNoteId }: CopyRecordingsInput): RecordingCopy[] {
    return this.repository.recordingsOf(tx, noteIds).map((original) => {
      const post = this.repository.postForRecording(tx, original.id);

      if (original.sealed_at === null && post?.messageId == null)
        throw featureErrors.invalidInput('Finish or discard recordings before merging notes');

      return {
        originalId: original.id,
        copiedId: this.repository.copy(tx, original, targetNoteId)
      };
    });
  }

  private requirePostNote(tx: Transaction, noteId: NoteId): void {
    if (!this.repository.noteExists(tx, noteId))
      throw featureErrors.invalidInput('Recording note is unavailable');
  }

  /** A recording that can still change: not sealed by a merge and not captured for posting. */
  private mutable(tx: Transaction, id: RecordingId): RecordingView {
    const row = this.required(this.repository.row(tx, id));

    if (row.sealed_at !== null) throw featureErrors.invalidInput('Recording is sealed');

    if (this.repository.postForRecording(tx, id))
      throw featureErrors.invalidInput('Recording has been captured for posting');

    return this.required(this.repository.view(tx, id));
  }

  private required<T>(value: T | undefined): T {
    if (value === undefined) throw featureErrors.notFound();

    return value;
  }
}
