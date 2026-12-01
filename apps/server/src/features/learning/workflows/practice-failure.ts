/** @file Owns practice failure within this feature. */

import { failureSchema, materialGenerationFailedSchema } from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { Learning } from '#server/features/learning/service/index';

export const practiceFailureWorkflow = defineWorkflow({
  name: 'practice-failure',
  version: 1,
  payload: Schema.Struct({ event: materialGenerationFailedSchema }),
  success: Schema.Boolean,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const practiceFailureRegistration = defineWorkflowHandler(practiceFailureWorkflow, {
  uses: { learning: Learning },
  execute: async ({ publish }, { event }) => {
    const { projectId } = event;

    if (event.kind !== 'quiz' || projectId === undefined) return false;

    return publish({ name: 'fail-practice-slot', success: Schema.Boolean }, ({ learning }) =>
      learning.failPracticeSlot({
        slotId: event.requestId,
        projectId,
        generationEventId: event.generationEventId,
        errorKind: event.errorKind
      })
    );
  },
  triggers: [
    {
      subscription: 'practice-failure',
      event: 'MaterialGenerationFailed',
      emits: []
    }
  ]
});

export const { handler: practiceFailureHandler } = practiceFailureRegistration;
