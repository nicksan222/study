/** @file Draws the video of one short and stores it. */

import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner, WorkflowStepContext } from '@nestjs/workflows';

import { eventOf, StartsOn } from '#core/outbox';
import type { OutboxEventOf, OutboxInput } from '#core/outbox';
import { exhausted, outcome } from '#core/workflows';

import * as shortErrors from '../errors.ts';
import { ShortPublicationService } from '../short-publication.service.ts';
import { ShortVideoService } from '../short-video.service.ts';
import { ShortWorkService } from '../short-work.service.ts';
import type { RenderClaim } from '../shorts.repository.types.ts';

/**
 * One video is drawn at a time, since encoding keeps a processor busy. Drawing and saving are one
 * step, so a video never passes through the workflow journal; a restart draws it again.
 */
@StartsOn('ShortRenderRequested', { subscription: 'shorts/rendering' })
@Workflow('shorts.rendering', { concurrency: { limit: 1 } })
export class ShortRenderingWorkflow implements WorkflowRunner<OutboxInput, void> {
  constructor(
    private readonly videos: ShortVideoService,
    private readonly publication: ShortPublicationService,
    private readonly work: ShortWorkService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<void> {
    const event = eventOf(input) as OutboxEventOf<'ShortRenderRequested'>;
    const claim = { id: event.shortId, eventId: event.eventId };
    const result = await ctx
      .step('render', async (step) =>
        outcome(
          () =>
            this.work.run([event.requestId, event.shortId], step.signal, async (signal) =>
              this.render(ctx, claim, { ...step, signal })
            ),
          step.signal
        )
      )
      .catch(exhausted);

    if (result.ok) return;

    await ctx.step('record-failure', async ({ attempt }) =>
      this.publication.failVideo(claim, result.kind, {
        instanceId: ctx.workflowId,
        step: 'record-failure',
        attempt
      })
    );

    throw shortErrors.fromFailure(result.kind, result.message);
  }

  private async render(
    ctx: WorkflowContext,
    claim: RenderClaim,
    { signal, attempt }: WorkflowStepContext
  ): Promise<void> {
    const drawing = await this.publication.drawing(claim);

    if (!drawing) return;

    const video = await this.videos.make(drawing, signal);

    await this.publication.saveVideo(claim, video, {
      instanceId: ctx.workflowId,
      step: 'render',
      attempt
    });
  }
}
