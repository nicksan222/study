/** @file Owns practice slot within this feature. */

import { failureSchema, practiceSlotRequestedSchema } from '@study/contracts';
import { text } from '@study/localization';
import { defineWorkflow, defineWorkflowHandler, isFailure } from '@study/server';
import { Schema } from 'effect';

import { Learning } from '#server/features/learning/service/index';
import { Materials } from '#server/features/materials/index';
import { Settings } from '#server/features/settings/index';

export const practiceSlotWorkflow = defineWorkflow({
  name: 'practice-slot',
  version: 1,
  payload: Schema.Struct({ event: practiceSlotRequestedSchema }),
  success: Schema.Boolean,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const practiceSlotRegistration = defineWorkflowHandler(practiceSlotWorkflow, {
  workload: 'bulk',
  uses: { learning: Learning, materials: Materials, settings: Settings },
  execute: ({ step }, { event }) =>
    step(
      { name: 'request-practice-material', success: Schema.Boolean },
      async ({ learning, materials, settings }) => {
        const slot = await learning.practiceSlot(event.slotId);

        const attempt = event.generationAttempt ?? 0;

        if (
          !slot ||
          slot.status !== 'pending' ||
          slot.generationAttempt !== BigInt(attempt) ||
          slot.epoch !== event.epoch ||
          slot.projectId !== event.projectId
        )
          return false;

        await materials.openGenerationScope({ scopeId: slot.epoch, projectId: slot.projectId });

        const generationEventId = attempt === 0 ? slot.slotId : `${slot.slotId}/retry/${attempt}`;
        const captured = await materials
          .materialGeneration({ requestId: slot.slotId, verifyOnly: true })
          .catch((error: unknown) => {
            if (isFailure(error) && error.kind === 'not_found') return undefined;

            throw error;
          });
        const request = captured ?? {
          projectId: slot.projectId,
          title: text(await settings.language(), 'PracticeQuestionTitle'),
          kind: 'quiz' as const,
          inputs: slot.inputs,
          scopeId: slot.epoch,
          questionSpec: { count: 1 as const, kind: slot.kind }
        };

        await materials.requestMaterialGenerationAttemptOnce({
          requestId: slot.slotId,
          generationEventId,
          request
        });

        return true;
      }
    ),
  triggers: [
    {
      subscription: 'practice-slot',
      event: 'PracticeSlotRequested',
      emits: ['MaterialGenerationRequested']
    }
  ]
});

export const { handler: practiceSlotHandler } = practiceSlotRegistration;
