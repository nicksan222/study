/** @file Records idempotent recording publications into note messages. */

import type { MessageId, NoteId, ProjectId, SourceId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { notes, sources } from '@study/db';
import { eq, messages, note_recording_posts } from '@study/db';
import { impactToken } from '@study/server';
import type { StoreResources } from '@study/server';

/** A recording publication request into a note. */
export type RecordingPostInput = {
  requestId: string;
  noteId: NoteId;
  sourceId: SourceId;
  projectId: ProjectId | null;
  durationMs: number;
};

function hash(input: RecordingPostInput) {
  return impactToken([
    input.requestId,
    input.noteId.toString(),
    input.sourceId.toString(),
    String(input.projectId),
    input.durationMs
  ]);
}

function assertRecordingContext(
  input: RecordingPostInput,
  note: typeof notes.$inferSelect | undefined,
  source: typeof sources.$inferSelect | undefined
) {
  if (
    !note ||
    !source ||
    source.project_id !== input.projectId ||
    source.origin !== 'recording' ||
    source.kind !== 'audio' ||
    !source.mime.startsWith('audio/')
  )
    throw new StudyError('invalid_input', 'recording note or source is unavailable');
}

/** Recording publication row access over one transaction. */
export function makeRecordingRows({ db }: StoreResources) {
  return {
    /** The message an earlier identical request published, or `null` when the request is new. */
    prepareRecordingPost(input: RecordingPostInput): MessageId | null {
      if (
        !input.requestId.trim() ||
        !Number.isSafeInteger(input.durationMs) ||
        input.durationMs < 0
      )
        throw new StudyError('invalid_input', 'invalid recording publication');

      const receipt = db.orm.query.note_recording_posts
        .findFirst({ where: { request_id: input.requestId } })
        .sync();

      if (receipt && receipt.input_hash !== hash(input))
        throw new StudyError('invalid_input', 'recording request does not match');

      if (receipt) return receipt.message_id;

      assertRecordingContext(
        input,
        db.orm.query.notes.findFirst({ where: { id: input.noteId } }).sync(),
        db.orm.query.sources.findFirst({ where: { id: input.sourceId } }).sync()
      );

      return null;
    },

    /** Marks the message as recorded and stores the request receipt. */
    finishRecordingPost(input: RecordingPostInput & { messageId: MessageId }) {
      db.orm
        .update(messages)
        .set({ recording_ms: BigInt(input.durationMs), recorded_in: input.sourceId })
        .where(eq(messages.id, input.messageId))
        .run();
      db.orm
        .insert(note_recording_posts)
        .values({
          request_id: input.requestId,
          note_id: input.noteId,
          input_hash: hash(input),
          message_id: input.messageId
        })
        .run();

      return input.messageId;
    }
  };
}
