/** @file Owns executions within this feature. */

import type {
  agentProgressInputSchema,
  agentProgressSchema,
  cancelExecutionInputSchema,
  executionIdSchema,
  executionsInputSchema
} from '@study/contracts';
import { agentProgressLimit } from '@study/contracts';
import { atomic, snapshotFeed, waitingFor, WorkflowControl } from '@study/server';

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

/** Compose workflow controls and persisted snapshot subscriptions over committed hints. */
export function* makeWorkflows() {
  const feed = yield* snapshotFeed;
  const waiting = yield* waitingFor({ control: WorkflowControl });

  return {
    agentProgress,
    /** Bound snapshot reads before querying and suppress unchanged revisions on the wire. */
    subscribeAgentProgress: (input: typeof agentProgressInputSchema.Type) =>
      feed(() => agentProgress(input), {
        throttle: '100 millis',
        unchanged: (a, b) =>
          a.length === b.length && a.every((run, index) => unchangedProgress(run, b[index]))
      }),
    execution: atomic((tx, { id }: { id: typeof executionIdSchema.Type }) =>
      tx.store(ExecutionStore).execution(id)
    ),
    findExecution: atomic((tx, { id }: { id: typeof executionIdSchema.Type }) =>
      tx.store(ExecutionStore).findExecution(id)
    ),
    executions,
    subscribeExecutions: (input: typeof executionsInputSchema.Type) =>
      feed(() => executions(input)),
    cancelExecution: waiting(
      async ({ atomic, control }, input: typeof cancelExecutionInputSchema.Type) => {
        await control.cancel(input);

        return atomic((tx) => tx.store(ExecutionStore).execution(input.id));
      }
    )
  };
}

/** Accounting may settle after the last progress revision, including after cancellation. */
function unchangedProgress(
  run: typeof agentProgressSchema.Type,
  other: typeof agentProgressSchema.Type | undefined
) {
  if (!other) return false;

  return (
    run.runId === other.runId &&
    run.revision === other.revision &&
    run.executionStatus === other.executionStatus &&
    unchangedUsage(run.usage, other.usage)
  );
}

function unchangedUsage(
  a: (typeof agentProgressSchema.Type)['usage'],
  b: (typeof agentProgressSchema.Type)['usage']
) {
  if (a === b) return true;

  if (!a || !b) return false;

  return a.input === b.input && a.output === b.output && a.requests === b.requests;
}
