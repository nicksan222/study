/** @file Coalesces commit hints and suppresses unchanged agent progress snapshots. */

import type { agentProgressInputSchema, agentProgressSchema } from '@study/contracts';
import { Effect, Stream } from 'effect';

import type { makeAgentProgress } from './agent-progress.ts';
import type { executionUpdates } from './execution-updates.ts';

export function makeSubscribeAgentProgress(
  updates: ReturnType<typeof executionUpdates>,
  agentProgress: ReturnType<typeof makeAgentProgress>
) {
  return (input: typeof agentProgressInputSchema.Type) =>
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
    );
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
