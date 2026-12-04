import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type {
  AppendRecordingInput,
  MessageId,
  NoteId,
  PostRecordingInput,
  ProjectId,
  RecordingId,
  RecordingPage,
  RecordingPageInput,
  RecordingPost,
  RecordingPostInput,
  RecordingView,
  SourceId
} from '@study/contracts';

import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { encodePcm, encodeRecordingWav, MAX_RECORDING_SAMPLES } from './codecs/audio.codec.ts';
import { RecordingsRepository } from './recordings.repository.ts';

export type RecordingPostSnapshot = RecordingPost & {
  readonly projectId: ProjectId | null;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly durationMs: number;
};

export interface FinishRecordingPostInput {
  readonly requestId: string;
  readonly sourceId: SourceId;
  readonly messageId: MessageId;
}

export interface CopyRecordingsInput {
  readonly noteIds: readonly NoteId[];
  readonly targetNoteId: NoteId;
}

export interface RecordingCopy {
  readonly originalId: RecordingId;
  readonly copiedId: RecordingId;
}

const changes = ['recordings'] as const;

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new StudyError('not_found', 'Recording missing');

  return value;
}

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
      if (!this.repository.noteExists(tx, noteId))
        throw new StudyError('not_found', 'Recording missing');

      const id = this.repository.create(tx, noteId, this.clock.unixSeconds());

      return required(this.repository.view(tx, id));
    });
  }

  append({ id, samples }: AppendRecordingInput): void {
    this.database.transaction(changes, (tx) => {
      const current = this.mutable(tx, id);

      if (current.samples + BigInt(samples.length) > BigInt(MAX_RECORDING_SAMPLES))
        throw new StudyError('invalid_input', 'Recording is too large');

      this.repository.appendChunk(tx, id, encodePcm(samples), this.clock.unixSeconds());
    });
  }

  get(id: RecordingId): RecordingView {
    return this.database.read((tx) => required(this.repository.view(tx, id)));
  }

  /** Recordings still open for dictation, newest first. */
  list({ limit, before }: RecordingPageInput): RecordingPage {
    return this.database.read((tx) => {
      const ids = this.repository.openIds(tx, {
        limit: limit + 1,
        ...(before === undefined ? {} : { before })
      });
      const items = ids.slice(0, limit).map((id) => required(this.repository.view(tx, id)));

      return { items, next: ids.length > limit ? (items.at(-1)?.id ?? null) : null };
    });
  }

  delete(id: RecordingId): boolean {
    return this.database.transaction(changes, (tx) => {
      if (!this.repository.row(tx, id)) return false;

      this.mutable(tx, id);

      return this.repository.delete(tx, id);
    });
  }

  recordingPost({ requestId }: RecordingPostInput): RecordingPost {
    return this.database.read((tx) => required(this.repository.postOf(tx, requestId)));
  }

  /**
   * Freezes the recording and requests its publication. Posting the same recording again with
   * the same name returns the original post.
   */
  postRecording(input: PostRecordingInput): RecordingPost {
    const name = input.name.trim();

    return this.database.transaction(changes, (tx) => {
      const recording = required(this.repository.view(tx, input.recording));

      if (recording.noteId !== input.note)
        throw new StudyError('invalid_input', 'Recording belongs to another note');

      const existing = this.repository.postForRecording(tx, input.recording);

      if (existing) {
        if (existing.name !== name)
          throw new StudyError('invalid_input', 'Recording post differs from captured intent');

        return required(this.repository.postOf(tx, existing.request_id));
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

      return required(this.repository.postOf(tx, requestId));
    });
  }

  recordingPostSnapshot({ requestId }: RecordingPostInput): RecordingPostSnapshot {
    return this.database.read((tx) => this.snapshot(tx, requestId));
  }

  /** Records where the post landed; a repeat with the same result is accepted. */
  finishRecordingPost(input: FinishRecordingPostInput): RecordingPost {
    return this.database.transaction(changes, (tx) => {
      const current = this.snapshot(tx, input.requestId);

      if (current.messageId !== null) {
        if (current.messageId !== input.messageId || current.sourceId !== input.sourceId)
          throw new StudyError('invalid_input', 'Recording result differs');
      } else this.repository.finish(tx, input.requestId, input.sourceId, input.messageId);

      return required(this.repository.postOf(tx, input.requestId));
    });
  }

  /** Copies the recordings of merged notes to `targetNoteId` as sealed snapshots. */
  copyNotes(tx: Transaction, { noteIds, targetNoteId }: CopyRecordingsInput): RecordingCopy[] {
    return this.repository.recordingsOf(tx, noteIds).map((original) => {
      const post = this.repository.postForRecording(tx, original.id);

      if (original.sealed_at === null && post?.message_id == null)
        throw new StudyError('invalid_input', 'Finish or discard recordings before merging notes');

      return {
        originalId: original.id,
        copiedId: this.repository.copy(tx, original, targetNoteId)
      };
    });
  }

  private snapshot(tx: Transaction, requestId: string): RecordingPostSnapshot {
    const row = required(this.repository.postRow(tx, requestId));

    if (!this.repository.noteExists(tx, row.note_id))
      throw new StudyError('invalid_input', 'Recording note is unavailable');

    return {
      ...required(this.repository.postOf(tx, requestId)),
      projectId: row.project_id,
      name: row.name,
      bytes: new Uint8Array(row.wav),
      durationMs: Number(row.duration_ms)
    };
  }

  /** A recording that can still change: not sealed by a merge and not captured for posting. */
  private mutable(tx: Transaction, id: RecordingId): RecordingView {
    const row = required(this.repository.row(tx, id));

    if (row.sealed_at !== null) throw new StudyError('invalid_input', 'Recording is sealed');

    if (this.repository.postForRecording(tx, id))
      throw new StudyError('invalid_input', 'Recording has been captured for posting');

    return required(this.repository.view(tx, id));
  }
}
