import type {
  SerializedWorkflowError,
  WorkflowJournalEntry,
  WorkflowWait
} from '@nestjs/workflows';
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

/** `undefined` is stored as SQL NULL so it reads back as never set. */
export function encode(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

export function decode(value: string | null): unknown {
  return value === null ? undefined : JSON.parse(value);
}

export function int(value: number | bigint): number;

export function int(value: number | bigint | null): number | null;

export function int(value: number | bigint | null): number | null {
  return value === null ? null : Number(value);
}

export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
