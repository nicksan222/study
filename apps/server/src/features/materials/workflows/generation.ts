/** @file Runs durable material generation and publishes the resulting version. */

import {
  failureSchema,
  StudyError,
  materialGenerationRequestedSchema,
  materialVersionIdSchema
} from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler, isFailure } from '@study/server';
import { Effect, Schema } from 'effect';

import { runMaterialGeneration } from '#server/features/materials/procedures/generation';
import { Materials } from '#server/features/materials/service/index';

export const materialGenerationWorkflow = defineWorkflow({
  name: 'material-generation',
  version: 1,
  payload: Schema.Struct({ event: materialGenerationRequestedSchema }),
  success: materialVersionIdSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const materialGenerationRegistration = defineWorkflowHandler(materialGenerationWorkflow, {
  workload: 'bulk',
  uses: {
    materials: Materials,
    procedures: Effect.succeed({ generate: runMaterialGeneration })
  },
  execute: async ({ materials, procedures, publish }, { event }) => {
    const initial = await materials.materialGeneration({
      requestId: event.requestId,
      eventId: event.eventId,
      verifyOnly: true
    });

    if (
      event.causationId !== null ||
      event.correlationId !== event.requestId ||
      event.inputVersion !== 1 ||
      event.depth !== 0 ||
      initial.id !== event.requestId ||
      initial.projectId !== event.projectId ||
      initial.kind !== event.kind
    )
      throw new StudyError('invalid_input', 'Material generation event identity mismatch');

    if (initial.resultVersionId !== null) return initial.resultVersionId;

    try {
      const publication = await procedures.generate({
        request: initial,
        generationEventId: event.eventId
      });

      return await publish(
        { name: 'publish-material', success: materialVersionIdSchema },
        ({ materials }) => materials.publishMaterialGeneration(publication)
      );
    } catch (error) {
      if (!isFailure(error)) throw error;

      await publish({ name: 'notify-material-generation-failed' }, ({ materials }) =>
        materials.notifyMaterialGenerationFailed({
          requestId: event.requestId,
          generationEventId: event.eventId,
          errorKind: error.kind
        })
      );

      throw error;
    }
  },
  triggers: [
    {
      subscription: 'material-generation',
      event: 'MaterialGenerationRequested',
      emits: ['MaterialPublished', 'MaterialGenerationFailed']
    }
  ]
});

export const { handler: materialGenerationHandler } = materialGenerationRegistration;
