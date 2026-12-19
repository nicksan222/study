/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Proves the Turso strategy and its fixture against a real Turso account.            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { Test } from '@nestjs/testing';
import { inject, test } from 'vite-plus/test';

import { ChangeFeedService } from '../../../change-feed.service.ts';
import { projects, syncBinding } from '../../../schema.ts';
import { temporaryDirectory } from '../../files.ts';
import { tursoDatabase } from './turso-database.fixture.ts';
import { TursoStrategy } from './turso.strategy.ts';

declare module 'vite-plus/test' {
  interface ProvidedContext {
    /** Set by the `remote` project from `TURSO_PLATFORM_TOKEN`; empty when the variable is unset. */
    tursoPlatformToken: string;
  }
}

const token = inject('tursoPlatformToken');

if (!token) throw new Error('TURSO_PLATFORM_TOKEN is not set');

/** One replica: a Turso strategy with its own change feed. */
const replica = () =>
  Test.createTestingModule({ providers: [ChangeFeedService, TursoStrategy] }).compile();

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
  const binding = {
    id: 1,
    provider: 'turso',
    url: remote.url,
    token: remote.authToken,
    database_name: remote.name
  } as const;
  const first = await (await replica()).get(TursoStrategy).open(`${dir.path}/first.db`);

  await first.orm.transaction(async (tx) => {
    await tx.insert(syncBinding).values(binding).run();
    await tx.insert(projects).values({ name: 'Shared', created_at: 1n, updated_at: 1n }).run();
  });
  // Closing waits for the sync that followed the transaction.
  await first.close();

  const pulled = Promise.withResolvers<void>();
  const other = await replica();

  // A pull that brings rows in tells every cached read it is stale.
  other.get(ChangeFeedService).subscribe(() => pulled.resolve());
  const second = await other.get(TursoStrategy).open(`${dir.path}/second.db`);

  try {
    await second.orm.transaction((tx) => tx.insert(syncBinding).values(binding).run());
    await pulled.promise;
    expect(await second.orm.select({ name: projects.name }).from(projects).all()).toEqual([
      { name: 'Shared' }
    ]);
  } finally {
    await second.close();
  }
});
