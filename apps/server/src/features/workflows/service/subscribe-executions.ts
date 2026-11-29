/** @file Streams execution pages after commit hints and scheduled recovery reads. */

import type { executionsInputSchema } from '@study/contracts';
import { Effect, Stream } from 'effect';

import type { executionUpdates } from './execution-updates.ts';
import type { makeExecutions } from './executions.ts';

export function makeSubscribeExecutions(
  updates: ReturnType<typeof executionUpdates>,
  executions: ReturnType<typeof makeExecutions>
) {
  return (input: typeof executionsInputSchema.Type) =>
    Effect.succeed(updates.pipe(Stream.mapEffect(() => executions(input))));
}
