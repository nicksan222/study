import { Schema } from 'effect';

import { errorKindSchema } from '../errors.ts';

export const executionIdSchema = Schema.String.check(Schema.isBetweenLength(1, 256)).pipe(
  Schema.brand('WorkflowExecutionId')
);

export type ExecutionId = typeof executionIdSchema.Type;

const timestampSchema = Schema.BigInt.check(
  Schema.isBetweenBigInt({ minimum: 0n, maximum: 9223372036854775807n })
);

export const configurationWaitReasonSchema = Schema.Literals([
  'auth',
  'config',
  'model_unavailable'
]);

export const executionSchema = Schema.Struct({
  id: executionIdSchema,
  workflow: Schema.String,
  correlationId: Schema.NullOr(Schema.String),
  status: Schema.Literals([
    'running',
    'suspended',
    'completed',
    'cancelled',
    'cancelling',
    'blocked'
  ]),
  outcome: Schema.NullOr(Schema.Literals(['success', 'failure'])),
  failureKind: Schema.NullOr(errorKindSchema),
  configurationWaitReason: Schema.NullOr(configurationWaitReasonSchema),
  canCancel: Schema.Boolean,
  createdAtMs: timestampSchema,
  updatedAtMs: timestampSchema
});

export type Execution = typeof executionSchema.Type;

export const executionCursorSchema = Schema.Struct({
  id: executionIdSchema,
  createdAtMs: timestampSchema
});

export const executionsInputSchema = Schema.Struct({
  workflows: Schema.optional(
    Schema.Array(Schema.String.check(Schema.isBetweenLength(1, 200))).check(
      Schema.isBetweenLength(1, 10)
    )
  ),
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  before: Schema.optional(executionCursorSchema),
  correlationId: Schema.optional(Schema.String.check(Schema.isBetweenLength(1, 256))),
  eventId: Schema.optional(Schema.String.check(Schema.isBetweenLength(1, 256)))
});

export type ExecutionsInput = typeof executionsInputSchema.Type;

export const executionsPageSchema = Schema.Struct({
  items: Schema.Array(executionSchema),
  next: Schema.NullOr(executionCursorSchema)
});

export const cancelExecutionInputSchema = Schema.Struct({
  id: executionIdSchema,
  mode: Schema.Literals(['safe', 'unsafe'])
});
