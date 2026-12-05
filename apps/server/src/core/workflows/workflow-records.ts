import type {
  SerializedWorkflowError,
  WorkflowJournalEntry,
  WorkflowStatus,
  WorkflowWait
} from '@nestjs/workflows';
import type { ExecutionStatus } from '@study/contracts';
import { z } from 'zod';

/** Schemas for the engine records the store keeps as JSON text. */

const serializedErrorSchema: z.ZodType<SerializedWorkflowError> = z.looseObject({
  name: z.string(),
  message: z.string(),
  stack: z.string().optional(),
  get compensation() {
    return serializedErrorSchema.optional();
  }
});

export const workflowErrorSchema = serializedErrorSchema.nullable();

export const workflowWaitsSchema: z.ZodType<WorkflowWait[]> = z.array(
  z.object({ signal: z.string(), key: z.string().nullable() })
);

export const workflowJournalEntrySchema: z.ZodType<WorkflowJournalEntry> = z.looseObject({
  name: z.string(),
  kind: z.enum([
    'step',
    'sleep',
    'signal',
    'any',
    'child',
    'commit',
    'now',
    'random',
    'uuid',
    'compensation',
    'retry'
  ]),
  status: z.enum(['pending', 'completed', 'failed', 'cancelled']),
  result: z.unknown().optional(),
  error: serializedErrorSchema.optional(),
  attempts: z.number(),
  wakeAt: z.number().nullable().optional(),
  progress: z.unknown().optional(),
  data: z.unknown().optional(),
  updatedAt: z.number().optional()
});

/** Parses JSON text written by the store and validates it against `schema`. */
export function readRecord<T>(schema: z.ZodType<T>, text: string): T {
  return schema.parse(JSON.parse(text));
}

const executionStatuses = {
  pending: 'queued',
  running: 'running',
  compensating: 'running',
  suspended: 'suspended',
  cancelled: 'cancelled',
  completed: 'completed',
  failed: 'completed',
  compensation_failed: 'completed'
} as const satisfies Record<WorkflowStatus, ExecutionStatus>;

/** Public status shared by execution and agent progress queries. */
export function executionStatusOf(
  status: WorkflowStatus,
  cancelRequested: boolean
): ExecutionStatus {
  const current = executionStatuses[status];

  return cancelRequested && current !== 'cancelled' && current !== 'completed'
    ? 'cancelling'
    : current;
}
