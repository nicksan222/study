/** @file Owns executions within this feature. */

import type {
  agentProgressInputSchema,
  cancelExecutionInputSchema,
  executionIdSchema,
  executionsInputSchema
} from '@study/contracts';
import { agentProgressLimit } from '@study/contracts';
import { atomic, waitingFor, WorkflowControl } from '@study/server';

import { AgentProgressStore } from '#server/features/workflows/store/agent-progress';
import { ExecutionStore } from '#server/features/workflows/store/index';

const agentProgress = atomic((tx, input: typeof agentProgressInputSchema.Type) =>
  tx.store(AgentProgressStore).agentProgress({ scope: input, limit: agentProgressLimit })
);

const executions = atomic((tx, input: typeof executionsInputSchema.Type) => {
  const store = tx.store(ExecutionStore);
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
    execution: atomic((tx, { id }: { id: typeof executionIdSchema.Type }) =>
      tx.store(ExecutionStore).execution(id)
    ),
    executions,
    cancelExecution: waiting(
      async ({ atomic, control }, input: typeof cancelExecutionInputSchema.Type) => {
        await control.cancel(input);

        return atomic((tx) => tx.store(ExecutionStore).execution(input.id));
      }
    )
  };
}
