import { z } from 'zod';

import { executionCursorSchema, executionSchema } from '../entities/execution.entity.ts';

const bounded = (max: number) => z.string().min(1).max(max);

export const executionsInputSchema = z.object({
  workflows: z.array(bounded(200)).min(1).max(10).optional(),
  limit: z.int().min(1).max(100),
  before: executionCursorSchema.optional(),
  correlationId: bounded(256).optional(),
  eventId: bounded(256).optional()
});

export type ExecutionsInput = z.infer<typeof executionsInputSchema>;

export const executionsPageSchema = z.object({
  items: z.array(executionSchema),
  next: executionCursorSchema.nullable()
});

export type ExecutionsPage = z.infer<typeof executionsPageSchema>;
