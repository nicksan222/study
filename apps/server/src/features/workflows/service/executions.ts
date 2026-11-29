/** @file Queries persisted executions and streams updates on commit hints. */

import type {
  agentProgressInputSchema,
  agentProgressSchema,
  cancelExecutionInputSchema,
  executionIdSchema,
  executionSchema,
  executionsInputSchema
} from '@study/contracts';
import { agentProgressLimit } from '@study/contracts';
import type { Transaction } from '@study/server';
import { databaseChanges, useStore, WorkflowControl } from '@study/server';
import type { Cause } from 'effect';
import { Effect, Queue, Stream } from 'effect';

import { AgentProgressStore } from '#server/features/workflows/store/agent-progress';
import { ExecutionStore } from '#server/features/workflows/store/index';

export function executionInTransaction(tx: Transaction, id: typeof executionIdSchema.Type) {
  return tx.store(ExecutionStore).execution(id);
}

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

/** Compose workflow controls and persisted snapshot subscriptions over committed hints. */
export function* makeWorkflows() {
  const changes = yield* databaseChanges;

  const control = yield* WorkflowControl;

  const store = yield* useStore(ExecutionStore);
  const progressStore = yield* useStore(AgentProgressStore);
  const agentProgress = (input: typeof agentProgressInputSchema.Type) =>
    progressStore.agentProgress({ scope: input, limit: agentProgressLimit });

  const executions = Effect.fnUntraced(function* (input: typeof executionsInputSchema.Type) {
    const items = yield* store.executions(input);

    const last = items.at(-1);

    const cursor = last ? { id: last.id, createdAtMs: last.createdAtMs } : null;

    const more =
      cursor && items.length === input.limit
        ? yield* store.executions({ ...input, before: cursor, limit: 1 })
        : [];

    return { items, next: more.length ? cursor : null };
  });

  /** Seed each viewer, coalesce commit hints and periodically recover from missed hints. */
  function* watchExecutions(queue: Queue.Queue<void, Cause.Done>) {
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        changes.subscribe(() => {
          Queue.offerUnsafe(queue, undefined);
        })
      ),
      (unsubscribe) => Effect.sync(unsubscribe)
    );
    yield* Queue.offer(queue, undefined);

    return yield* Effect.forever(
      Effect.sleep('1 second').pipe(Effect.andThen(Queue.offer(queue, undefined)))
    );
  }

  const updates = Stream.callback<void>((queue) => Effect.gen(() => watchExecutions(queue)), {
    bufferSize: 1,
    strategy: 'sliding'
  });

  return {
    agentProgress,
    /** Bound snapshot reads before querying and suppress unchanged revisions on the wire. */
    subscribeAgentProgress: (input: typeof agentProgressInputSchema.Type) =>
      Effect.succeed(
        updates.pipe(
          // Keep only the latest pending hint and bound reads before loading full snapshots.
          Stream.throttle({ units: 1, duration: '100 millis', cost: () => 1 }),
          Stream.mapEffect(() => agentProgress(input)),
          Stream.changesWith(
            (a, b) =>
              a.length === b.length && a.every((run, index) => unchangedProgress(run, b[index]))
          )
        )
      ),
    execution: store.execution,
    findExecution: store.findExecution,
    executions,
    subscribeExecutions: (input: typeof executionsInputSchema.Type) =>
      Effect.succeed(updates.pipe(Stream.mapEffect(() => executions(input)))),
    cancelExecution: (input: typeof cancelExecutionInputSchema.Type) =>
      control.cancel(input).pipe(Effect.andThen(store.execution(input.id)))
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
