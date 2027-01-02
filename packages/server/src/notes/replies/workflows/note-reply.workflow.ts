import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';

import { StudyError } from '#api/errors';
import type { ErrorKind } from '#api/errors';
import { eventOf, StartsOn } from '#core/outbox';
import type { OutboxEventOf, OutboxInput } from '#core/outbox';
import {
  AgentProgressService,
  parseStored,
  stringify,
  WorkflowConfigurationService,
  exhausted,
  outcome
} from '#core/workflows';

import { publishReplyInputSchema } from '../../dto/reply-inputs.dto.ts';
import type { ReplySnapshotInput } from '../../dto/reply-inputs.dto.ts';
import { NoteMode } from '../../entities/note-mode.entity.ts';
import type { ReplySnapshot } from '../../entities/reply.entity.ts';
import * as featureErrors from '../../errors.ts';
import { NotesService } from '../../notes.service.ts';
import { NoteReplyGenerationService } from '../note-reply-generation.service.ts';
import { replyAttachmentChanged } from '../reply-attachments-wake.service.ts';

type ReplyEvent = OutboxEventOf<'NoteGenerationRequested'>;

const generateStep = 'generate-reply';

const publishStep = 'publish-reply';

/** Generates from captured note content and commits once while the publication attempt owns it. */
@StartsOn('NoteGenerationRequested', {
  subscription: 'notes/reply',
  emits: ['NoteTitleRequested']
})
@Workflow('notes.reply')
export class NoteReplyWorkflow implements WorkflowRunner<OutboxInput, string> {
  constructor(
    private readonly notes: NotesService,
    private readonly generation: NoteReplyGenerationService,
    private readonly progress: AgentProgressService,
    private readonly configuration: WorkflowConfigurationService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input);

    if (event.type !== 'NoteGenerationRequested' || event.requestId !== event.correlationId)
      throw featureErrors.invalidInput('Reply event identity mismatch');

    const request = { requestId: event.requestId };
    const attachments = await this.awaitAttachments(ctx, request);

    if (!attachments.ok) return this.fail(ctx, event, attachments);

    const generation = await this.configuration.runWhenConfigured<string>(ctx, (round) => {
      const step = round === 1 ? generateStep : `${generateStep}/${round}`;

      return this.generateReply(ctx, request, event, step);
    });

    if (!generation.ok) return this.fail(ctx, event, generation);

    const publication = parseStored(publishReplyInputSchema, generation.value);
    const published = await ctx
      .step(publishStep, ({ attempt }) =>
        outcome(async () =>
          String(
            await this.notes.publishReply(publication, {
              eventId: event.eventId,
              instanceId: ctx.workflowId,
              step: publishStep,
              attempt
            })
          )
        )
      )
      .catch(exhausted);

    if (!published.ok) return this.fail(ctx, event, published);

    return published.value;
  }

  private generateReply(
    ctx: WorkflowContext,
    request: ReplySnapshotInput,
    event: ReplyEvent,
    step: string
  ) {
    return ctx
      .step(
        step,
        async ({ signal, attempt }) => {
          const result = await outcome(async () => {
            const owner = { eventId: event.eventId, instanceId: ctx.workflowId, step, attempt };
            const snapshot = await this.notes.sealReplyAttachments(request, owner);

            this.verifyEvent(snapshot, event);
            const verify = async () => {
              signal.throwIfAborted();
              await this.notes.requireReplySnapshot(request, event.eventId);
            };
            const reply = await this.generation.generate(
              snapshot,
              await this.notes.noteMode(snapshot.noteId),
              {
                signal,
                attempt,
                phase: 'generating',
                observe: async (observation) => this.progress.observe(owner, observation)
              },
              verify
            );

            await verify();

            return stringify(publishReplyInputSchema.parse(reply));
          });

          signal.throwIfAborted();

          return result;
        },
        { retry: { attempts: 4 } }
      )
      .catch(exhausted);
  }

  private verifyEvent(snapshot: ReplySnapshot, event: ReplyEvent): void {
    const origin = snapshot.generation?.origin;
    const operation = origin === undefined || origin === 'answer' ? 'reply' : 'rewrite';

    if (
      snapshot.noteId !== event.noteId ||
      snapshot.messageId !== event.messageId ||
      snapshot.versionId !== event.versionId ||
      snapshot.requestId !== event.requestId ||
      operation !== event.operation
    )
      throw featureErrors.invalidInput('Reply event identity mismatch');
  }

  private async awaitAttachments(ctx: WorkflowContext, input: ReplySnapshotInput) {
    for (let change = 0; ; change++) {
      const status = await ctx
        .step(`attachment-readiness-${change}`, () =>
          outcome(async () => (await this.notes.replyAttachmentWaitKeys(input)).map(String))
        )
        .catch(exhausted);

      if (!status.ok || status.value.length === 0) return status;

      const waits = Object.fromEntries(
        status.value.map((key) => [key, ctx.signalWait(replyAttachmentChanged, { key })])
      );

      await ctx.waitForAny(`attachment-change-${change}`, waits);
    }
  }

  /** Whether the captured request still stands, so a refusal came from the provider and not the note. */
  private async answerable(event: ReplyEvent): Promise<boolean> {
    const request = { requestId: event.requestId };

    try {
      await this.notes.replyAttachmentWaitKeys(request);
      await this.notes.requireReplySnapshot(request, event.eventId);

      return true;
    } catch (error) {
      if (error instanceof StudyError) return false;

      throw error;
    }
  }

  private async fail(
    ctx: WorkflowContext,
    event: ReplyEvent,
    failure: { kind: ErrorKind; message: string }
  ): Promise<never> {
    await ctx.step('settle-failed-reply', async ({ attempt }) => {
      const owner = {
        eventId: event.eventId,
        instanceId: ctx.workflowId,
        step: 'settle-failed-reply',
        attempt
      };

      try {
        const snapshot = await this.notes.replySnapshot({ requestId: event.requestId });

        if (snapshot.generation?.conversion) await this.notes.failConversion(event, owner);
        else if (
          (await this.notes.noteMode(event.noteId)) !== NoteMode.Assistant &&
          ['invalid_input', 'not_found', 'unsupported'].includes(failure.kind) &&
          !(await this.answerable(event))
        )
          await this.notes.abandonReply(event, owner);
      } catch (error) {
        if (!(error instanceof StudyError && error.kind === 'not_found')) throw error;
      }
    });

    throw featureErrors.fromFailure(failure.kind, failure.message);
  }
}
