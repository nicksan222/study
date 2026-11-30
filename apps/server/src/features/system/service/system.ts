/** @file Owns system within this feature. */

import type { materialSearchInputSchema, searchInputSchema } from '@study/contracts';
import { atomic, useStore, WorkerLifecycle } from '@study/server';
import { Effect } from 'effect';

import { HealthStore, SystemStore } from '#server/features/system/store/index';

import { healthData } from './health.ts';

export function* systemOperations() {
  const workers = yield* WorkerLifecycle;

  const health = yield* useStore(HealthStore);

  return {
    health: () =>
      health.health(undefined).pipe(
        Effect.flatMap(() => workers.started),
        Effect.map(healthData)
      ),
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
    startWorkers: () => workers.start,
    stopWorkers: () => workers.stop
  };
}
