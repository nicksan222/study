import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { messageIdSchema, sourceIdSchema } from '@study/contracts';

import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { jsonSafe } from '../../core/workflows/schema-json.service.ts';
import { NotesService } from '../../notes/notes.service.ts';
import { SourcesService } from '../../sources/sources.service.ts';
import * as featureErrors from '../errors.ts';
import { RecordingsService } from '../recordings.service.ts';

/**
 * Publishes a posted recording: imports its WAV as a source, attaches it to the note as a
 * message, then records both on the post. Each step is journaled, so a restart resumes it.
 * The output is the `RecordingPost` with its ids as text; read it with
 * `WorkflowControlService.resultOf(id, recordingPostSchema)`.
 */
@StartsOn('RecordingPostRequested', {
  subscription: 'recordings/post',
  emits: ['SourceProcessingRequested']
})
@Workflow('recordings.post')
export class RecordingPostWorkflow implements WorkflowRunner<OutboxInput, unknown> {
  constructor(
    private readonly recordings: RecordingsService,
    private readonly sources: SourcesService,
    private readonly notes: NotesService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<unknown> {
    const event = eventOf(input) as OutboxEventOf<'RecordingPostRequested'>;
    const { requestId } = event;
    const snapshot = this.recordings.recordingPostSnapshot({ requestId });

    if (
      snapshot.recordingId !== event.recordingId ||
      snapshot.noteId !== event.noteId ||
      snapshot.projectId !== event.projectId ||
      event.eventId !== requestId
    )
      throw featureErrors.invalidInput('Recording event does not match captured intent');

    if (snapshot.messageId !== null) return jsonSafe(this.recordings.recordingPost({ requestId }));

    const source = await ctx.step('import-recording', () =>
      String(
        this.sources.importRecording({
          requestId,
          projectId: snapshot.projectId,
          noteId: snapshot.noteId,
          name: snapshot.name,
          bytes: snapshot.bytes,
          durationMs: snapshot.durationMs
        }).id
      )
    );
    const sourceId = sourceIdSchema.parse(BigInt(source));
    const message = await ctx.step('attach-recording', () =>
      String(
        this.notes.postRecordingMessage({
          requestId,
          projectId: snapshot.projectId,
          noteId: snapshot.noteId,
          sourceId,
          durationMs: snapshot.durationMs
        })
      )
    );
    const messageId = messageIdSchema.parse(BigInt(message));

    return jsonSafe(this.recordings.finishRecordingPost({ requestId, sourceId, messageId }));
  }
}
