import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import type { Transaction } from '#core/database/database.service';
import { messages, note_recording_posts, notes, sources } from '#core/database/index';

import type { MessageId } from '../../api/ids.ts';
import * as featureErrors from '../errors.ts';
import type { RecordingMessageInput } from './note-recording-posts.types.ts';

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
  async prepare(tx: Transaction, input: RecordingMessageInput): Promise<MessageId | null> {
    if (!input.requestId.trim() || !Number.isSafeInteger(input.durationMs) || input.durationMs < 0)
      throw featureErrors.invalidInput('Invalid recording publication');

    const receipt = await tx
      .select()
      .from(note_recording_posts)
      .where(eq(note_recording_posts.request_id, input.requestId))
      .get();

    if (receipt) {
      if (receipt.input_hash !== inputHash(input))
        throw featureErrors.invalidInput('Recording request does not match');

      return receipt.message_id;
    }

    await this.assertRecordingSource(tx, input);

    return null;
  }

  private async assertRecordingSource(tx: Transaction, input: RecordingMessageInput) {
    const note = await tx
      .select({ id: notes.id })
      .from(notes)
      .where(eq(notes.id, input.noteId))
      .get();
    const source = await tx.select().from(sources).where(eq(sources.id, input.sourceId)).get();

    if (
      !note ||
      !source ||
      source.project_id !== input.projectId ||
      source.origin !== 'recording' ||
      source.kind !== 'audio' ||
      !source.mime.startsWith('audio/')
    )
      throw featureErrors.invalidInput('Recording note or source is unavailable');
  }

  async finish(
    tx: Transaction,
    input: RecordingMessageInput,
    messageId: MessageId
  ): Promise<MessageId> {
    await tx
      .update(messages)
      .set({ recording_ms: BigInt(input.durationMs), recorded_in: input.sourceId })
      .where(eq(messages.id, messageId))
      .run();
    await tx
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
