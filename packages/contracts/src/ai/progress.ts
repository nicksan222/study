import { z } from 'zod';

import { errorKindSchema } from '../errors.ts';
import { agentPhaseSchema } from '../workflows/entities/agent-phase.entity.ts';
import {
  executionIdSchema,
  executionStatusSchema
} from '../workflows/entities/execution.entity.ts';

export const agentRunIdSchema = z.string().min(1).max(256).brand<'AgentRunId'>();

export type AgentRunId = z.infer<typeof agentRunIdSchema>;

const agentToolDetailSchema = z.object({
  text: z.string().max(12000),
  truncated: z.boolean()
});

/** Semantic presentation belongs to the declared work, independently of internal identifiers. */
export const procedurePurposeSchema = z.enum([
  'procedure',
  'material',
  'draft',
  'agent',
  'operation',
  'history',
  'plan',
  'quiz',
  'flashcards',
  'novelty',
  'repair',
  'publish',
  'prepare',
  'response',
  'title',
  'grade'
]);

export type ProcedurePurpose = z.infer<typeof procedurePurposeSchema>;

export const procedureTraceSchema = z.object({
  kind: z.enum(['procedure', 'agent', 'operation']),
  parentRunId: agentRunIdSchema.nullable(),
  parentToolCallId: z.string().optional(),
  purpose: procedurePurposeSchema,
  attempt: z.int().min(1),
  startedAtMs: z.bigint(),
  finishedAtMs: z.bigint().optional(),
  input: agentToolDetailSchema.optional(),
  output: agentToolDetailSchema.optional()
});

export type ProcedureTrace = z.infer<typeof procedureTraceSchema>;

const procedureUsageSchema = z.object({
  input: z.number(),
  output: z.number(),
  requests: z.number()
});

const toolIdentity = { toolCallId: z.string(), toolName: z.string() };

export const agentUpdateSchema = z.union([
  z.object({ type: z.literal('text-delta'), text: z.string() }),
  z.object({
    type: z.literal('tool-start'),
    ...toolIdentity,
    input: agentToolDetailSchema.optional()
  }),
  z.object({
    type: z.literal('tool-finish'),
    ...toolIdentity,
    outcome: z.enum(['success', 'failure', 'cancelled']),
    output: agentToolDetailSchema.optional(),
    errorKind: errorKindSchema.optional()
  })
]);

export type AgentUpdate = z.infer<typeof agentUpdateSchema>;

export const agentObservationSchema = z.object({
  runId: agentRunIdSchema,
  agentId: z.string(),
  phase: agentPhaseSchema.optional(),
  mode: z.enum(['text', 'object']),
  trace: procedureTraceSchema.optional(),
  event: z.union([
    agentUpdateSchema,
    z.object({ type: z.literal('start') }),
    z.object({ type: z.literal('complete'), output: agentToolDetailSchema.optional() }),
    z.object({ type: z.literal('failed'), kind: errorKindSchema })
  ])
});

export type AgentObservation = z.infer<typeof agentObservationSchema>;

export const agentToolProgressSchema = z.object({
  ...toolIdentity,
  status: z.enum(['running', 'completed', 'failed', 'cancelled']),
  input: agentToolDetailSchema.optional(),
  output: agentToolDetailSchema.optional(),
  errorKind: errorKindSchema.optional(),
  startedAtMs: z.bigint().optional(),
  finishedAtMs: z.bigint().optional()
});

export type AgentToolProgress = z.infer<typeof agentToolProgressSchema>;

export const agentProgressSchema = z.object({
  runId: agentRunIdSchema,
  executionId: executionIdSchema,
  executionStatus: executionStatusSchema,
  agentId: z.string(),
  trace: procedureTraceSchema.optional(),
  usage: procedureUsageSchema.optional(),
  phase: agentPhaseSchema.optional(),
  mode: z.enum(['text', 'object']),
  status: z.enum(['running', 'completed', 'failed', 'cancelled']),
  failureKind: errorKindSchema.nullable(),
  text: z.string(),
  tools: z.array(agentToolProgressSchema),
  revision: z.bigint(),
  updatedAtMs: z.bigint()
});

export type AgentProgress = z.infer<typeof agentProgressSchema>;

export const agentProgressInputSchema = z.union([
  z.object({ executionId: executionIdSchema }),
  z.object({ correlationId: z.string().min(1).max(256) })
]);

export type AgentProgressInput = z.infer<typeof agentProgressInputSchema>;

export const agentProgressLimit = 100;

export const agentProgressPageSchema = z.array(agentProgressSchema).max(agentProgressLimit);
