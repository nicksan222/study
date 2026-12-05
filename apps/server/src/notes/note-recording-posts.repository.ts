import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type { MessageId, NoteId, ProjectId, SourceId } from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';
import { eq, messages, note_recording_posts, notes, sources } from '../core/database/index.ts';

export interface RecordingMessageInput {
  readonly requestId: string;
  readonly noteId: NoteId;
  readonly sourceId: SourceId;
  readonly projectId: ProjectId | null;
  readonly durationMs: number;
}

function inputHash(input: RecordingMessageInput): string {
  return new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify([
        input.requestId,
        String(input.noteId),
        String(input.sourceId),
        String(input.projectId),
        input.durationMs
      ])
    )
    .digest('hex');
}

/** Receipts that make attaching a posted recording to its note idempotent per request. */
@Injectable()
export class NoteRecordingPostsRepository {
  /** Returns the message already posted for this request, or null once the note and source are verified. */
  prepare(tx: Transaction, input: RecordingMessageInput): MessageId | null {
    if (!input.requestId.trim() || !Number.isSafeInteger(input.durationMs) || input.durationMs < 0)
      throw new StudyError('invalid_input', 'Invalid recording publication');

    const receipt = tx.orm
      .select()
      .from(note_recording_posts)
      .where(eq(note_recording_posts.request_id, input.requestId))
      .get();

    if (receipt) {
      if (receipt.input_hash !== inputHash(input))
        throw new StudyError('invalid_input', 'Recording request does not match');

      return receipt.message_id;
    }

    this.assertRecordingSource(tx, input);

    return null;
  }

  private assertRecordingSource(tx: Transaction, input: RecordingMessageInput) {
    const note = tx.orm
      .select({ id: notes.id })
      .from(notes)
      .where(eq(notes.id, input.noteId))
      .get();
    const source = tx.orm.select().from(sources).where(eq(sources.id, input.sourceId)).get();

    if (
      !note ||
      !source ||
      source.project_id !== input.projectId ||
      source.origin !== 'recording' ||
      source.kind !== 'audio' ||
      !source.mime.startsWith('audio/')
    )
      throw new StudyError('invalid_input', 'Recording note or source is unavailable');
  }

  finish(tx: Transaction, input: RecordingMessageInput, messageId: MessageId): MessageId {
    tx.orm
      .update(messages)
      .set({ recording_ms: BigInt(input.durationMs), recorded_in: input.sourceId })
      .where(eq(messages.id, messageId))
      .run();
    tx.orm
      .insert(note_recording_posts)
      .values({
        request_id: input.requestId,
        note_id: input.noteId,
        input_hash: inputHash(input),
        message_id: messageId
      })
      .run();

    return messageId;
  }
}
