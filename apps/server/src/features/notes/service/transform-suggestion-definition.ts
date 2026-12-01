/** @file Defines the durable contract for generating transformation field suggestions. */

import { failureSchema } from '@study/contracts';
import { transformSuggestionRequestedSchema } from '@study/contracts';
import { defineWorkflow } from '@study/server';
import { Schema } from 'effect';

export const transformSuggestionWorkflow = defineWorkflow({
  name: 'transform-suggestion',
  version: 1,
  payload: Schema.Struct({ event: transformSuggestionRequestedSchema }),
  success: Schema.String,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});
