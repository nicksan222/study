import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import { z } from 'zod';

import { eventOf, StartsOn } from '../../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../../core/outbox/outbox.decorators.ts';
import { exhausted, outcome, settled } from '../../../core/workflows/workflow-engine.module.ts';
import { LearningService } from '../../learning.service.ts';

type PublishedEvent = OutboxEventOf<'MaterialPublished'>;

const slotIdSchema = z.uuid();

/** Starts the practice attempt for a slot whose generated question was published. */
@StartsOn('MaterialPublished', { subscription: 'learning/practice-publication' })
@Workflow('learning.practice-publication')
export class PracticePublicationWorkflow implements WorkflowRunner<OutboxInput, boolean> {
  constructor(private readonly learning: LearningService) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<boolean> {
    const event = eventOf(input) as PublishedEvent;
    const slotId = slotIdSchema.safeParse(event.generationRequestId ?? event.causationId);

    if (!slotId.success) return false;

    const published = await ctx
      .step('publish-practice-slot', () =>
        outcome(
          () =>
            this.learning.publishPracticeSlot({
              slotId: slotId.data,
              versionId: event.materialVersionId
            }) !== null
        )
      )
      .catch(exhausted);

    return settled<boolean>(published);
  }
}
