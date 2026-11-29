/** @file Pages persisted executions and inspects executions in caller transactions. */

import type { executionIdSchema, executionSchema, executionsInputSchema } from '@study/contracts';
import type { Transaction, useStore } from '@study/server';
import { Effect } from 'effect';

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

export function makeExecutions(
  store: Effect.Success<ReturnType<typeof useStore<typeof ExecutionStore>>>
) {
  return Effect.fnUntraced(function* (input: typeof executionsInputSchema.Type) {
    const items = yield* store.executions(input);

    const last = items.at(-1);

    const cursor = last ? { id: last.id, createdAtMs: last.createdAtMs } : null;

    const more =
      cursor && items.length === input.limit
        ? yield* store.executions({ ...input, before: cursor, limit: 1 })
        : [];

    return { items, next: more.length ? cursor : null };
  });
}
