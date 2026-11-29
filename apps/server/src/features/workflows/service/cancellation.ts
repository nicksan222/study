/** @file Cancels native executions for correlated requests and retired work. */

import { executionIdSchema, StudyError } from '@study/contracts';
import { transaction, WorkflowControl } from '@study/server';
import { Effect, Option, Schema } from 'effect';

import { correlatedExecutions } from './executions.ts';

export const cancelCorrelatedExecutions = Effect.fnUntraced(function* (
  requestId: string,
  workflow: string
) {
  const runs = yield* transaction((tx) =>
    correlatedExecutions(tx, requestId).filter((run) => run.workflow === workflow && run.canCancel)
  );

  if (!runs.length) return;

  const control = yield* Effect.serviceOption(WorkflowControl);

  if (Option.isNone(control))
    return yield* Effect.fail(
      new StudyError('unsupported', 'Native cancellation control is unavailable')
    );

  for (const run of runs) yield* control.value.cancel({ id: run.id, mode: 'safe' });
});

export const interruptRetiredExecutions = Effect.fnUntraced(function* (ids: readonly string[]) {
  const control = yield* Effect.serviceOption(WorkflowControl);

  if (Option.isNone(control)) return;

  for (const id of ids)
    yield* control.value
      .cancel({ id: Schema.decodeUnknownSync(executionIdSchema)(id), mode: 'unsafe' })
      .pipe(Effect.ignore);
});
