import { z } from 'zod';

import { errorKindSchema } from '../../api/errors.ts';
import { configurationWaitReasonSchema } from './configuration-wait.entity.ts';

export const executionIdSchema = z.string().min(1).max(256).brand<'WorkflowExecutionId'>();

export type ExecutionId = z.infer<typeof executionIdSchema>;

const timestampSchema = z.bigint().min(0n).max(9223372036854775807n);

export const sourceIngestionWorkflow = 'sources.ingestion';

export const sourceCorrectionWorkflow = 'sources.correction';

const executionStatuses = [
  'queued',
  'running',
  'suspended',
  'completed',
  'cancelled',
  'cancelling'
] as const;

export const executionStatusSchema = z.enum(executionStatuses);

export type ExecutionStatus = z.infer<typeof executionStatusSchema>;

export const executionSchema = z.object({
  id: executionIdSchema,
  workflow: z.string(),
  correlationId: z.string().nullable(),
  status: executionStatusSchema,
  outcome: z.enum(['success', 'failure']).nullable(),
  failureKind: errorKindSchema.nullable(),
  configurationWaitReason: configurationWaitReasonSchema.nullable(),
  canCancel: z.boolean(),
  createdAtMs: timestampSchema,
  updatedAtMs: timestampSchema
});

export type Execution = z.infer<typeof executionSchema>;

export const executionCursorSchema = z.object({
  id: executionIdSchema,
  createdAtMs: timestampSchema
});

export type ExecutionCursor = z.infer<typeof executionCursorSchema>;
