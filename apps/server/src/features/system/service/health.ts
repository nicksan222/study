/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Builds the canonical health response from the worker lifecycle state.              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Feature services own application rules and coordinate typed store operations.          │
 * │ - Validates or coordinates feature-level operations.                                     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses owned stores and platform transactions rather than querying SQLite directly.        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { useStore, WorkerLifecycle } from '@study/server';
import { Effect } from 'effect';

import type { HealthStore } from '#server/features/system/store/index';

type HealthReads = Effect.Success<ReturnType<typeof useStore<typeof HealthStore>>>;

export function health(
  read: HealthReads['health'],
  workers: Pick<WorkerLifecycle['Service'], 'started'>
) {
  return () =>
    read(undefined).pipe(
      Effect.flatMap(() => workers.started),
      Effect.map(healthData)
    );
}

export const healthData = (workersRunning: boolean) => ({
  protocolVersion: 1,
  workersRunning,
  testMode: false
});
