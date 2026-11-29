/** @file Idempotently attaches a recording as a note message. */

import type { NoteId, ProjectId, SourceId } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { RecordingPostStore } from '#server/features/notes/store/recording';

import { postMessageInTransaction } from './post-message.ts';

export function postRecordingMessage(input: {
  requestId: string;
  noteId: NoteId;
  sourceId: SourceId;
  projectId: ProjectId | null;
  durationMs: number;
}) {
  return publicationTransaction((tx) => {
    const recording = tx.store(RecordingPostStore);

    const existing = recording.prepareRecordingPost(input);

    if (existing !== null) return existing;

    const message = postMessageInTransaction(tx, {
      noteId: input.noteId,
      text: '',
      sourceIds: [input.sourceId]
    });

    return recording.finishRecordingPost({ ...input, messageId: message.id });
  });
}
