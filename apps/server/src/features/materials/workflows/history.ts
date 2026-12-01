/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Executes durable history cleanup with cancellation and guarded native Activities.  │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Cancels exactly retired executions before synchronous content cleanup.                 │
 * │ - Settles failures and rejects stale attempts through the Material service.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Native Workflow owns execution lifetime; Materials owns transactional cleanup policy.    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { failureSchema } from '@study/contracts';
import { materialHistoryPruneRequestedSchema } from '@study/contracts';
import { historyPruneSchema } from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler } from '@study/server';
import { Schema } from 'effect';

import { Materials } from '#server/features/materials/index';

export const materialHistoryWorkflow = defineWorkflow({
  name: 'material-history-prune',
  version: 1,
  payload: Schema.Struct({ event: materialHistoryPruneRequestedSchema }),
  success: historyPruneSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

export const materialHistoryRegistration = defineWorkflowHandler(materialHistoryWorkflow, {
  uses: { materials: Materials },
  execute: async (context, { event }) => {
    const previous = await context.materials.historyPrune({ operationId: event.operationId });

    if (previous.status === 'completed' || previous.attempt !== event.attempt) return previous;

    return context.cleanup({
      name: 'prune-material-history',
      success: historyPruneSchema,
      executions: ({ materials }) => materials.materialHistoryExecutions(event.operationId),
      publish: ({ materials }) =>
        materials.finishMaterialHistory({
          operationId: event.operationId,
          attempt: event.attempt
        }),
      settle: ({ materials }, errorKind) =>
        materials.failMaterialHistory({
          operationId: event.operationId,
          errorKind,
          attempt: event.attempt
        }),
      failureMessage: 'Material cleanup failed'
    });
  },
  triggers: [
    { subscription: 'material-history-prune', event: 'MaterialHistoryPruneRequested', emits: [] }
  ]
});
