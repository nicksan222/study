import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';

import { eventOf, StartsOn } from '../../core/outbox/outbox.decorators.ts';
import type { OutboxEventOf, OutboxInput } from '../../core/outbox/outbox.decorators.ts';
import { LearningService } from '../learning.service.ts';
import { exhausted, outcome, settled } from './support/step-outcome.ts';

type FailedEvent = OutboxEventOf<'MaterialGenerationFailed'>;

/** Records a failed practice question generation on its slot so the learner can retry it. */
@StartsOn('MaterialGenerationFailed', { subscription: 'learning/practice-failure' })
@Workflow('learning.practice-failure')
export class PracticeFailureWorkflow {
  constructor(private readonly learning: LearningService) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<boolean> {
    const event = eventOf(input) as FailedEvent;
    const { projectId } = event;

    if (event.kind !== 'quiz' || projectId === undefined) return false;

    const failed = await ctx
      .step('fail-practice-slot', () =>
        outcome(() =>
          this.learning.failPracticeSlot({
            slotId: event.requestId,
            projectId,
            generationEventId: event.generationEventId,
            errorKind: event.errorKind
          })
        )
      )
      .catch(exhausted);

    return settled<boolean>(failed);
  }
}
