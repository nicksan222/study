import type { allDependencies, Change } from '@study/server/api';

import type { TestApp } from './create-test-app.ts';

type Scope = (typeof allDependencies)[number];

/**
 * Runs `mutate` with the change stream open and resolves with the first change that names
 * `scope`. The stream is subscribed before `mutate` starts, so its commit cannot be missed.
 */
export async function awaitChange(
  app: TestApp,
  scope: Scope,
  mutate: () => Promise<unknown>
): Promise<Change> {
  const controller = new AbortController();

  try {
    const changes = await app.client.system.changes({}, { signal: controller.signal });

    await mutate();

    for await (const change of changes)
      if (change !== 'external' && change.includes(scope)) return change;

    throw new Error(`change stream ended before reporting ${scope}`);
  } finally {
    controller.abort();
  }
}
