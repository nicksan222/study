/** @file Centralizes the durable terminal-state check shared by workflow storage and execution control. Completed and cancelled executions cannot be claimed for further work. */

import type { executionSchema } from '@study/contracts';

/** Durable completion and cancellation both fence future execution. */
export function isTerminalExecution(status: (typeof executionSchema.Type)['status']): boolean {
  return status === 'completed' || status === 'cancelled';
}
