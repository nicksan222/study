import { connect } from '@tursodatabase/sync';
import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from '../files.ts';
import { projects, syncBinding } from '../schema.ts';
import { LibraryEngine } from './library.engine.ts';
import { LocalEngine } from './local.engine.ts';
import { TursoEngine } from './turso.engine.ts';

/** A Turso engine whose remote is unreachable, counting the requests it would have sent. */
class Offline extends TursoEngine {
  requests = 0;

  protected override request(): Promise<Response> {
    this.requests++;

    return Promise.reject(new Error('Offline'));
  }
}

const engines = () => {
  const local = new LocalEngine();
  const turso = new Offline(local);

  return { turso, library: new LibraryEngine(local, turso) };
};

test('a library with a sync binding reopens on Turso, offline, with the same rows', async () => {
  await using dir = await temporaryDirectory('study-sync-');
  const path = dir.path + '/library.db';
  const { turso, library } = engines();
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

      // The remote is unreachable: the exchange fails and the library keeps serving.
      await expect(synced.sync()).rejects.toThrow('Offline');
      // A copy would carry Turso's change log, so the engine refuses rather than write one.
      await expect(synced.copy(dir.path + '/copy.sqlite', 64 * 1024 * 1024)).rejects.toThrow(
        'cannot be copied'
      );
      expect(await Bun.file(dir.path + '/copy.sqlite').exists()).toBe(false);
      expect(await synced.orm.select({ name: projects.name }).from(projects).all()).toEqual([
        { name: 'Kept' }
      ]);
    } finally {
      await synced.close();
    }
  }

  expect(turso.requests).toBeGreaterThan(0);
});

test('a library on Turso without a binding never opens a network connection', async () => {
  await using dir = await temporaryDirectory('study-sync-');
  const { turso } = engines();
  const unbound = await turso.open(dir.path + '/library.db');

  try {
    await unbound.orm
      .insert(projects)
      .values({ name: 'Own', created_at: 1n, updated_at: 1n })
      .run();

    expect(await unbound.sync()).toEqual({ pulled: false });
    expect(turso.requests).toBe(0);
  } finally {
    await unbound.close();
  }
});

test('a library from before sync bindings opens locally', async () => {
  await using dir = await temporaryDirectory('study-sync-');
  const path = dir.path + '/library.db';
  const old = new Bun.SQL(`sqlite://${path}`);

  await old`CREATE TABLE projects (id integer PRIMARY KEY)`;
  await old.close();

  expect(await engines().turso.serves(path)).toBe(false);
});

test('a synced library whose schema changed while closed is refused', async () => {
  await using dir = await temporaryDirectory('study-sync-');
  const path = dir.path + '/library.db';

  const { turso, library } = engines();

  await (await turso.open(path)).close();

  const engine = await connect({ path, url: () => null });

  await engine.run('DROP INDEX messages_thread_idx');
  await engine.close();

  await expect(library.open(path)).rejects.toThrow('Unsupported snapshot schema');
});
