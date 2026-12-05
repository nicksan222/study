import { assert, test as vitest } from 'vite-plus/test';
import type { TestAPI, TestContext } from 'vite-plus/test';

import { createTestResources, temporaryTestDirectory } from '../testing/support/resources.ts';
import { createTestDatabase } from './test-database.ts';

export const test = vitest
  .extend('assert', () => assert)
  .extend('temporaryDirectory', () => temporaryTestDirectory)
  .extend('resources', async ({ task: _task }, { onCleanup }) => {
    const resources = createTestResources();

    onCleanup(() => resources.close());

    return resources;
  })
  .extend('databases', async ({ resources }) => async (migrationsFolder?: string) => {
    const fixture = await createTestDatabase(migrationsFolder);
    const owned = resources.manage({ close: fixture.cleanup });

    return {
      dir: fixture.dir,
      path: fixture.path,
      prepare: fixture.prepare,
      open: (...args: Parameters<typeof fixture.open>) =>
        resources.acquire(() => fixture.open(...args)),
      cleanup: owned.close,
      [Symbol.asyncDispose]: owned.close
    };
  })
  .extend('database', async ({ databases }) => databases())
  .extend('db', async ({ database }) => database.open())
  .extend('createTestDatabase', { scope: 'worker' }, () => createTestDatabase);

export type DatabaseAssert = typeof assert;

export type DatabaseContext =
  typeof test extends TestAPI<infer Fixtures> ? TestContext & Fixtures : never;
