import { connect } from '@tursodatabase/sync';
import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { syncServer } from '../../../test/testing/support/index.ts';
import { Db } from './db.ts';
import { temporaryDirectory } from './files.ts';
import { LibrarySqlite } from './library-sqlite.strategy.ts';
import { projects, syncBinding } from './schema.ts';

test('a library with a sync binding reopens on Turso, offline, with the same rows', async () => {
  await using dir = await temporaryDirectory('study-sync-');
  const path = dir.path + '/library.db';
  const library = new LibrarySqlite();
  const local = await library.open(path);

  try {
    await local.orm.insert(projects).values({ name: 'Kept', created_at: 1n, updated_at: 1n }).run();
    await local.orm
      .insert(syncBinding)
      .values({
        id: 1,
        provider: 'turso',
        url: 'libsql://unreachable.invalid',
        token: 'token',
        database_name: 'library'
      })
      .run();
  } finally {
    await local.close();
  }

  expect(await Bun.file(path + '-info').exists()).toBe(false);

  for (let open = 0; open < 2; open++) {
    const synced = await library.open(path);

    try {
      expect(await Bun.file(path + '-info').exists()).toBe(true);
      expect(await synced.orm.select({ name: projects.name }).from(projects).all()).toEqual([
        { name: 'Kept' }
      ]);

      const row = await synced.orm
        .insert(projects)
        .values({ name: `Turso ${open}`, created_at: 2n, updated_at: 2n })
        .returning()
        .get();

      expect(row?.id).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
      await synced.orm
        .delete(projects)
        .where(sql`name = ${`Turso ${open}`}`)
        .run();
    } finally {
      await synced.close();
    }
  }
});

test('a library from before sync bindings opens locally', async () => {
  await using dir = await temporaryDirectory('study-sync-');
  const path = dir.path + '/library.db';
  const old = new Bun.SQL(`sqlite://${path}`);

  await old`CREATE TABLE projects (id integer PRIMARY KEY)`;
  await old.close();

  expect(await Db.isSynced(path)).toBe(false);
});

test('a synced library whose schema changed while closed is refused', async () => {
  await using dir = await temporaryDirectory('study-sync-');
  const path = dir.path + '/library.db';

  await (await Db.openSynced(path)).close();

  const engine = await connect({ path, url: () => null });

  await engine.run('DROP INDEX messages_thread_idx');
  await engine.close();

  await expect(new LibrarySqlite().open(path)).rejects.toThrow('Unsupported snapshot schema');
});

test('two libraries converge through a sync server, including writes made before it was set', async () => {
  await using remote = await syncServer();
  await using dir = await temporaryDirectory('study-sync-');
  await using laptop = await opened(dir.path + '/laptop.db');
  await using phone = await opened(dir.path + '/phone.db');
  const names = async ({ orm }: typeof laptop) =>
    (await orm.select({ name: projects.name }).from(projects).orderBy(projects.name).all()).map(
      ({ name }) => name
    );
  const exchange = ({ replica }: typeof laptop) =>
    replica!.exchange({ url: remote.url, token: '' });

  await project(laptop, 'Cells');
  await exchange(laptop);
  await project(phone, 'DNA');

  expect(await exchange(phone)).toBe(true);
  expect(await exchange(laptop)).toBe(true);
  expect(await names(laptop)).toEqual(['Cells', 'DNA']);
  expect(await names(phone)).toEqual(['Cells', 'DNA']);
});

async function opened(path: string) {
  const handle = await Db.openSynced(path);

  return Object.assign(handle, { [Symbol.asyncDispose]: () => handle.close() });
}

async function project({ orm }: Awaited<ReturnType<typeof opened>>, name: string) {
  await orm.insert(projects).values({ name, created_at: 1n, updated_at: 1n }).run();
}
