/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Proves the Turso engine and its fixture against a real Turso account.              │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { inject, test } from 'vite-plus/test';

import { temporaryDirectory } from '../files.ts';
import { projects, syncBinding } from '../schema.ts';
import { LocalEngine } from './local.engine.ts';
import { tursoDatabase } from './turso-database.fixture.ts';
import { TursoEngine } from './turso.engine.ts';

declare module 'vite-plus/test' {
  interface ProvidedContext {
    /** Set by the `remote` project from `TURSO_PLATFORM_TOKEN`; empty when the variable is unset. */
    tursoPlatformToken: string;
  }
}

const token = inject('tursoPlatformToken');

if (!token) throw new Error('TURSO_PLATFORM_TOKEN is not set');

test('a Turso database lives exactly as long as the test holds it', async ({ expect }) => {
  const database = await tursoDatabase(token);

  {
    await using held = database;

    expect(await held.exists()).toBe(true);
    expect(held.url).toMatch(/^turso:\/\/study-e2e-[0-9a-f]{8}-[a-z0-9.-]+\.turso\.io$/);
  }

  expect(await database.exists()).toBe(false);
});

test('two replicas of one library exchange rows through Turso', async ({ expect }) => {
  await using remote = await tursoDatabase(token);
  await using dir = await temporaryDirectory('study-remote-');
  const engine = new TursoEngine(new LocalEngine());
  const replica = async (name: string) => {
    const handle = await engine.open(`${dir.path}/${name}.db`);

    await handle.orm
      .insert(syncBinding)
      .values({
        id: 1,
        provider: 'turso',
        url: remote.url,
        token: remote.authToken,
        database_name: remote.name
      })
      .run();

    return handle;
  };

  const first = await replica('first');

  try {
    await first.orm
      .insert(projects)
      .values({ name: 'Shared', created_at: 1n, updated_at: 1n })
      .run();
    await first.sync();
  } finally {
    await first.close();
  }

  const second = await replica('second');

  try {
    expect(await second.sync()).toEqual({ pulled: true });
    expect(await second.orm.select({ name: projects.name }).from(projects).all()).toEqual([
      { name: 'Shared' }
    ]);
  } finally {
    await second.close();
  }
});
