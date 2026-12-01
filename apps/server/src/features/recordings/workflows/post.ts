/** @file Owns post within this feature. */

import {
  StudyError,
  failureSchema,
  messageIdSchema,
  recordingPostRequestedSchema,
  recordingPostSchema,
  sourceIdSchema
} from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { Notes } from '#server/features/notes/index';
import { Recordings } from '#server/features/recordings/service/index';
import { Sources } from '#server/features/sources/index';

export const recordingPostWorkflow = defineWorkflow({
  name: 'recording-post',
  version: 1,
  payload: Schema.Struct({ event: recordingPostRequestedSchema }),
  success: recordingPostSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const recordingPostRegistration = defineWorkflowHandler(recordingPostWorkflow, {
  uses: { recordings: Recordings, sources: Sources, notes: Notes },
  execute: async ({ recordings, publish }, { event }) => {
    const snapshot = await recordings.recordingPostSnapshot({ requestId: event.requestId });

    if (
      snapshot.recordingId !== event.recordingId ||
      snapshot.noteId !== event.noteId ||
      snapshot.projectId !== event.projectId ||
      event.eventId !== event.requestId
    )
      throw new StudyError('invalid_input', 'Recording event does not match captured intent');

    if (snapshot.messageId !== null)
      return recordings.recordingPost({ requestId: event.requestId });

    const sourceId = await publish(
      { name: 'import-recording', success: sourceIdSchema },
      async ({ sources }) => {
        const source = await sources.importRecording({
          requestId: event.requestId,
          projectId: snapshot.projectId,
          noteId: snapshot.noteId,
          name: snapshot.name,
          bytes: snapshot.bytes,
          durationMs: snapshot.durationMs
        });

        return source.id;
      }
    );
    const messageId = await publish(
      { name: 'attach-recording', success: messageIdSchema },
      ({ notes }) =>
        notes.postRecordingMessage({
          requestId: event.requestId,
          projectId: snapshot.projectId,
          noteId: snapshot.noteId,
          sourceId,
          durationMs: snapshot.durationMs
        })
    );

    return publish(
      { name: 'finish-recording-post', success: recordingPostSchema },
      ({ recordings }) =>
        recordings.finishRecordingPost({ requestId: event.requestId, sourceId, messageId })
    );
  },
  triggers: [
    {
      subscription: 'recording-post',
      event: 'RecordingPostRequested',
      emits: ['SourceProcessingRequested']
    }
  ]
});

export const { handler: recordingPostHandler } = recordingPostRegistration;
