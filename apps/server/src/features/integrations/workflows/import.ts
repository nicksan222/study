/** @file Owns import within this feature. */

import {
  failureSchema,
  integrationImportRequestedSchema,
  integrationImportSchema
} from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler } from '@study/server';
import type { AsyncContext, WorkflowContext } from '@study/server';
import { Schema } from 'effect';

import { Integrations } from '#server/features/integrations/index';

const integrationImportWorkflow = defineWorkflow({
  name: 'integration-import',
  version: 1,
  payload: Schema.Struct({ event: integrationImportRequestedSchema }),
  success: integrationImportSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

type Uses = { integrations: typeof Integrations };

export const integrationImportRegistration = defineWorkflowHandler(integrationImportWorkflow, {
  uses: { integrations: Integrations },
  execute: async (context, { event }) => {
    const input = { id: event.importId, attempt: event.attempt };
    let key: string | undefined;
    const activity = (
      { publish }: Pick<WorkflowContext<Uses>, 'publish'>,
      name: string,
      execute: (context: AsyncContext<Uses>) => Promise<{ readonly status: string }>
    ) =>
      publish(
        { name, success: Schema.Boolean, retry: 'resumable' },
        async (inner) => (await execute(inner)).status === 'running'
      );

    try {
      await activity(context, 'reserve-destinations', ({ integrations }) =>
        integrations.reserveImport(input)
      );
      const state = await context.integrations.import(input);

      if (state.status !== 'running') return state;

      for (const item of state.items.filter((entry) => entry.status === 'pending')) {
        key = item.key;
        const itemKey = key;
        const result = await activity(context, `publish/${item.key}`, ({ integrations }) =>
          integrations.publishImportItem({ ...input, key: itemKey })
        );

        if (!result) return await context.integrations.import(input);

        key = undefined;
      }

      await activity(context, 'finish-import', ({ integrations }) =>
        integrations.settleImport({ ...input, errorKind: null })
      );

      return await context.integrations.import(input);
    } catch (error) {
      return context.settle(error, 'Integration import failed', (inner, errorKind) =>
        activity(inner, 'settle-failure', ({ integrations }) =>
          integrations.settleImport({ ...input, errorKind, key })
        )
      );
    }
  },
  triggers: [
    {
      subscription: 'integration-import',
      event: 'IntegrationImportRequested',
      emits: ['SourceProcessingRequested', 'PagePublished']
    }
  ]
});
