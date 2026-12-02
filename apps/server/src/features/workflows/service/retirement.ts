/** @file Owns retirement within this feature. */

import type { executionSchema, executionsInputSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { ExecutionStore } from '#server/features/workflows/store/index';

/** Inspect native runs in a caller transaction without transferring execution ownership. */
export function correlatedExecutions(tx: Transaction, correlationId: string, eventId?: string) {
  const rows: (typeof executionSchema.Type)[] = [];

  let before: typeof executionsInputSchema.Type.before;

  for (;;) {
    const page = tx
      .store(ExecutionStore)
      .executions({ correlationId, eventId, limit: 100, before });

    rows.push(...page);

    const last = page.at(-1);

    if (page.length < 100 || !last) return rows;

    before = { id: last.id, createdAtMs: last.createdAtMs };
  }
}

/** Whether the runs of one `operationId/attempt` event exist and all completed or were cancelled. */
export function attemptTerminal(tx: Transaction, operationId: string, attempt: number) {
  const runs = correlatedExecutions(tx, operationId, `${operationId}/${attempt}`);

  return (
    runs.length > 0 && runs.every((run) => run.status === 'completed' || run.status === 'cancelled')
  );
}
