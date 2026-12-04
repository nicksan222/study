/** @file Reads, lists and cancels workflow executions and reads agent progress. */

import type {
  agentProgressInputSchema,
  cancelExecutionInputSchema,
  ExecutionId,
  ExecutionsInput
} from '@study/contracts';
import { atomic, waitingFor, WorkflowControl } from '@study/server';

import { WorkflowsStore } from '#server/features/workflows/store/index';

const agentProgress = atomic((tx, scope: typeof agentProgressInputSchema.Type) =>
  tx.store(WorkflowsStore).agentProgress(scope)
);

const executions = atomic((tx, input: ExecutionsInput) => {
  const store = tx.store(WorkflowsStore);
  const items = store.executions(input);
  const last = items.at(-1);
  const cursor = last ? { id: last.id, createdAtMs: last.createdAtMs } : null;
  const more =
    cursor && items.length === input.limit
      ? store.executions({ ...input, before: cursor, limit: 1 })
      : [];

  return { items, next: more.length ? cursor : null };
});

/** Compose workflow execution reads and controls. */
export function* makeWorkflows() {
  const waiting = yield* waitingFor({ control: WorkflowControl });

  return {
    agentProgress,
    execution: atomic((tx, { id }: { id: ExecutionId }) => tx.store(WorkflowsStore).execution(id)),
    executions,
    cancelExecution: waiting(
      async ({ atomic, control }, input: typeof cancelExecutionInputSchema.Type) => {
        await control.cancel(input);

        return atomic((tx) => tx.store(WorkflowsStore).execution(input.id));
      }
    )
  };
}
