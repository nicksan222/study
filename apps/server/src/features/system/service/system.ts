/** @file Owns system within this feature. */

import type { StudyError, materialSearchInputSchema, searchInputSchema } from '@study/contracts';
import { atomic } from '@study/server';
import type { Waiting } from '@study/server';
import type { Effect } from 'effect';

import { HealthStore, SystemStore } from '#server/features/system/store/index';

/** The worker lifecycle as callable operations, so async bodies can await them. */
export type Workers = {
  readonly started: () => Effect.Effect<boolean>;
  readonly start: () => Effect.Effect<void, StudyError>;
  readonly stop: () => Effect.Effect<void, StudyError>;
};

export function systemOperations(waiting: Waiting<{ workers: Effect.Effect<Workers> }>) {
  return {
    health: waiting(async ({ atomic, workers }) => {
      atomic((tx) => tx.store(HealthStore).health(undefined));

      return { protocolVersion: 1, workersRunning: await workers.started(), testMode: false };
    }),
    materialSearch: atomic((tx, input: typeof materialSearchInputSchema.Type) => ({
      hits: tx
        .store(SystemStore)
        .searches({ ...input, kinds: ['material'] })
        .flatMap((hit) =>
          hit.target.type === 'material'
            ? [{ ...hit, kind: 'material' as const, target: hit.target }]
            : []
        )
    })),
    search: atomic((tx, input: typeof searchInputSchema.Type) => ({
      hits: tx.store(SystemStore).searches(input)
    })),
    startWorkers: waiting(async ({ workers }) => workers.start()),
    stopWorkers: waiting(async ({ workers }) => workers.stop())
  };
}
