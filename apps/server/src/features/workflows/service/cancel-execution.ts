/** @file Requests native cancellation and reads the resulting durable execution state. */

import type { cancelExecutionInputSchema } from '@study/contracts';
import type { useStore, WorkflowControl } from '@study/server';
import { Effect } from 'effect';

import type { ExecutionStore } from '#server/features/workflows/store/index';

export function makeCancelExecution(
  control: WorkflowControl['Service'],
  store: Effect.Success<ReturnType<typeof useStore<typeof ExecutionStore>>>
) {
  return (input: typeof cancelExecutionInputSchema.Type) =>
    control.cancel(input).pipe(Effect.andThen(store.execution(input.id)));
}
