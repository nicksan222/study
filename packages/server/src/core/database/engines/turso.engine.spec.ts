import { connect } from '@tursodatabase/sync';
import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from '../files.ts';
import { projects, syncBinding } from '../schema.ts';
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

const local = new LocalEngine();

const binding = {
  id: 1,
  provider: 'turso',
  url: 'libsql://unreachable.invalid',
  token: 'token',
  database_name: 'library'
} as const;

test('Turso takes over a local library once it is bound, and keeps it', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/library.db';
  const turso = new Offline(local);

  expect(await turso.serves(path)).toBe(false);

  const created = await local.open(path);

  try {
    await created.orm
      .insert(projects)
      .values({ name: 'Kept', created_at: 1n, updated_at: 1n })
      .run();
    expect(await turso.serves(path)).toBe(false);
    await created.orm.insert(syncBinding).values(binding).run();
  } finally {
    await created.close();
  }

  expect(await turso.serves(path)).toBe(true);

  const bound = await turso.open(path);

  try {
    expect(await bound.orm.select({ name: projects.name }).from(projects).all()).toEqual([
      { name: 'Kept' }
    ]);
    await bound.orm.delete(syncBinding).run();
  } finally {
    await bound.close();
  }

  // Turso's own files mark the library as its own, with or without a binding.
  expect(await turso.serves(path)).toBe(true);
});

test('a bound library keeps serving while its remote is unreachable', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const turso = new Offline(local);
  const library = await turso.open(dir.path + '/library.db');

  try {
    await library.orm.insert(syncBinding).values(binding).run();

    const row = await library.orm
      .insert(projects)
      .values({ name: 'Own', created_at: 1n, updated_at: 1n })
      .returning()
      .get();

    expect(row?.id).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
    await expect(library.sync()).rejects.toThrow('Offline');
    expect(await library.orm.select({ name: projects.name }).from(projects).all()).toEqual([
      { name: 'Own' }
    ]);
  } finally {
    await library.close();
  }
});

test('a library on Turso without a binding never opens a network connection', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const turso = new Offline(local);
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

test('a library on Turso refuses to be copied to a snapshot', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const library = await new Offline(local).open(dir.path + '/library.db');
  const target = dir.path + '/copy.sqlite';

  try {
    // A copy would carry Turso's change log, which the local engine cannot open.
    await expect(library.copy(target, 64 * 1024 * 1024)).rejects.toThrow('cannot be copied');
    expect(await Bun.file(target).exists()).toBe(false);
  } finally {
    await library.close();
  }
});

test('a library from before sync bindings is not a Turso library', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/library.db';
  const old = new Bun.SQL(`sqlite://${path}`);

  await old`CREATE TABLE projects (id integer PRIMARY KEY)`;
  await old.close();

  expect(await new Offline(local).serves(path)).toBe(false);
});

test('a Turso library whose schema changed while closed is refused', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/library.db';
  const turso = new Offline(local);

  await (await turso.open(path)).close();

  const engine = await connect({ path, url: () => null });

  await engine.run('DROP INDEX messages_thread_idx');
  await engine.close();

  await expect(turso.open(path)).rejects.toThrow('Unsupported snapshot schema');
});
