/** @file Runs durable material generation and publishes the resulting version. */

import {
  failureSchema,
  StudyError,
  materialGenerationRequestedSchema,
  materialVersionIdSchema
} from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler, isFailure } from '@study/server';
import { Schema } from 'effect';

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

type GenerationEvent = typeof materialGenerationRequestedSchema.Type;

/** Whether `event` is the original, unchained request for exactly this stored generation. */
function identifiesGeneration(
  event: GenerationEvent,
  generation: { readonly id: string } & Pick<GenerationEvent, 'projectId' | 'kind'>
) {
  return (
    event.causationId === null &&
    event.correlationId === event.requestId &&
    event.inputVersion === 1 &&
    event.depth === 0 &&
    generation.id === event.requestId &&
    generation.projectId === event.projectId &&
    generation.kind === event.kind
  );
}

export const materialGenerationRegistration = defineWorkflowHandler(materialGenerationWorkflow, {
  workload: 'bulk',
  uses: {
    materials: Materials,
    generateMaterial: runMaterialGeneration
  },
  execute: async ({ materials, generateMaterial, publish }, { event }) => {
    const initial = await materials.materialGeneration({
      requestId: event.requestId,
      eventId: event.eventId,
      verifyOnly: true
    });

    if (!identifiesGeneration(event, initial))
      throw new StudyError('invalid_input', 'Material generation event identity mismatch');

    if (initial.resultVersionId !== null) return initial.resultVersionId;

    try {
      const publication = await generateMaterial({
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
