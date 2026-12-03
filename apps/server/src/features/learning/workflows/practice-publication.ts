/** @file Owns practice publication within this feature. */

import { failureSchema, materialPublishedSchema } from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { Learning } from '#server/features/learning/service/index';

export const practicePublicationWorkflow = defineWorkflow({
  name: 'practice-publication',
  version: 1,
  payload: Schema.Struct({ event: materialPublishedSchema }),
  success: Schema.Boolean,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const practicePublicationRegistration = defineWorkflowHandler(practicePublicationWorkflow, {
  uses: { learning: Learning },
  execute: async ({ publish }, { event }) => {
    const slotId = event.generationRequestId ?? event.causationId;

    if (!slotId || !Schema.is(Schema.String.check(Schema.isUUID()))(slotId)) return false;

    return publish(
      { name: 'publish-practice-slot', success: Schema.Boolean },
      async ({ learning }) =>
        (await learning.publishPracticeSlot({ slotId, versionId: event.materialVersionId })) !==
        null
    );
  },
  triggers: [
    {
      subscription: 'practice-publication',
      event: 'MaterialPublished',
      emits: []
    }
  ]
});

export const { handler: practicePublicationHandler } = practicePublicationRegistration;
