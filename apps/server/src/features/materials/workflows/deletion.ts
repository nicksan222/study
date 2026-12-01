/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Runs retryable Material cleanup using native cancellation and guarded Activity.    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Retains durable ownership and content-free retirement state.                           │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Feature policy uses public participants; native Workflow owns execution.                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { failureSchema } from '@study/contracts';
import { materialDeletionRequestedSchema } from '@study/contracts';
import { materialDeletionSchema } from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { Materials } from '#server/features/materials/index';

export const materialDeletionWorkflow = defineWorkflow({
  name: 'material-deletion',
  version: 1,
  payload: Schema.Struct({ event: materialDeletionRequestedSchema }),
  success: materialDeletionSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const materialDeletionRegistration = defineWorkflowHandler(materialDeletionWorkflow, {
  uses: { materials: Materials },
  execute: async (context, { event }) => {
    const previous = await context.materials.deletion({ materialId: event.materialId });

    if (previous.status === 'completed' || previous.attempt !== event.attempt) return previous;

    return context.cleanup({
      name: 'retire-material-content',
      success: materialDeletionSchema,
      executions: ({ materials }) => materials.materialDeletionExecutions(event.materialId),
      publish: ({ materials }) =>
        materials.finishMaterialDeletion({ materialId: event.materialId, attempt: event.attempt }),
      settle: ({ materials }, errorKind) =>
        materials.failMaterialDeletion({
          materialId: event.materialId,
          errorKind,
          attempt: event.attempt
        }),
      failureMessage: 'Material cleanup failed'
    });
  },
  triggers: [{ subscription: 'material-deletion', event: 'MaterialDeletionRequested', emits: [] }]
});

export const { handler: materialDeletionHandler } = materialDeletionRegistration;
