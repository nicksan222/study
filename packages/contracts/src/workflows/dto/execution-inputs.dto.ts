import { z } from 'zod';

import { executionIdSchema } from '../entities/execution.entity.ts';

export const executionIdInputSchema = z.object({ id: executionIdSchema });

export type ExecutionIdInput = z.infer<typeof executionIdInputSchema>;

export const cancellationModeSchema = z.enum(['safe', 'unsafe']);

export type CancellationMode = z.infer<typeof cancellationModeSchema>;

export const cancelExecutionInputSchema = z.object({
  id: executionIdSchema,
  mode: cancellationModeSchema
});

export type CancelExecutionInput = z.infer<typeof cancelExecutionInputSchema>;
