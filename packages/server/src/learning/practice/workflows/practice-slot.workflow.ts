import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowRunner } from '@nestjs/workflows';
import type { MaterialGenerationInput, MaterialGenerationSnapshot } from '@study/server/api';

import { eventOf, StartsOn } from '#core/outbox/outbox.decorators';
import type { OutboxEventOf, OutboxInput } from '#core/outbox/outbox.decorators';
import { exhausted, outcome, settled } from '#core/workflows/workflow-engine.module';

import { StudyError } from '../../../api/errors.ts';
import { MaterialsService } from '../../../materials/materials.service.ts';
import type { PracticeSlot } from '../../entities/practice.entity.ts';
import { LearningService } from '../../learning.service.ts';

type SlotEvent = OutboxEventOf<'PracticeSlotRequested'>;

function currentSlot(slot: PracticeSlot | null, event: SlotEvent): slot is PracticeSlot {
  return (
    slot !== null &&
    slot.status === 'pending' &&
    slot.generationAttempt === BigInt(event.generationAttempt) &&
    slot.epoch === event.epoch &&
    slot.projectId === event.projectId
  );
}

/** The generation request a captured snapshot was made from. */
function capturedRequest(snapshot: MaterialGenerationSnapshot): MaterialGenerationInput {
  return {
    ...(snapshot.projectId === undefined ? {} : { projectId: snapshot.projectId }),
    title: snapshot.title,
    ...(snapshot.autoTitle === undefined ? {} : { autoTitle: snapshot.autoTitle }),
    kind: snapshot.kind,
    inputs: snapshot.inputs,
    ...(snapshot.instruction === undefined ? {} : { instruction: snapshot.instruction }),
    ...(snapshot.scopeId === undefined ? {} : { scopeId: snapshot.scopeId }),
    ...(snapshot.questionSpec === undefined ? {} : { questionSpec: snapshot.questionSpec }),
    ...(snapshot.quizConfig === undefined ? {} : { quizConfig: snapshot.quizConfig })
  };
}

/** Requests one practice question for a pending slot, reusing the slot's generation request. */
@StartsOn('PracticeSlotRequested', {
  subscription: 'learning/practice-slot',
  emits: ['MaterialGenerationRequested']
})
@Workflow('learning.practice-slot')
export class PracticeSlotWorkflow implements WorkflowRunner<OutboxInput, boolean> {
  constructor(
    private readonly learning: LearningService,
    private readonly materials: MaterialsService
  ) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<boolean> {
    const event = eventOf(input) as SlotEvent;
    const requested = await ctx
      .step('request-practice-material', () => outcome(async () => this.request(event)))
      .catch(exhausted);

    return settled<boolean>(requested);
  }

  private async request(event: SlotEvent): Promise<boolean> {
    const slot = await this.learning.practiceSlot(event.slotId);
    const attempt = event.generationAttempt;

    if (!currentSlot(slot, event)) return false;

    await this.materials.openGenerationScope({ scopeId: slot.epoch, projectId: slot.projectId });

    const generationEventId = attempt === 0 ? slot.slotId : `${slot.slotId}/retry/${attempt}`;
    // A replay or retry reuses the request captured by the first attempt.
    const captured =
      (await this.materials.activeMaterialGenerations({ projectId: slot.projectId })).find(
        (request) => request.id === slot.slotId
      ) ?? (attempt === 0 ? undefined : await this.captured(slot.slotId));
    const request: MaterialGenerationInput = captured
      ? capturedRequest(captured)
      : {
          projectId: slot.projectId,
          title: await this.learning.practiceQuestionTitle(),
          kind: 'quiz',
          inputs: slot.inputs,
          scopeId: slot.epoch,
          questionSpec: { count: 1, kind: slot.kind }
        };

    await this.materials.requestMaterialGenerationAttemptOnce({
      requestId: slot.slotId,
      generationEventId,
      request
    });

    return true;
  }

  private async captured(requestId: string): Promise<MaterialGenerationSnapshot | undefined> {
    try {
      return this.materials.materialGeneration({ requestId, verifyOnly: true });
    } catch (error) {
      if (error instanceof StudyError && error.kind === 'not_found') return undefined;

      throw error;
    }
  }
}
