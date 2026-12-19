import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { ChangeFeedService } from '../../../change-feed.service.ts';
import { projects, syncBinding } from '../../../schema.ts';
import { temporaryDirectory } from '../../files.ts';
import { SqliteStrategy } from '../sqlite/sqlite.strategy.ts';
import { TursoStrategy } from './turso.strategy.ts';

const strategies = await Test.createTestingModule({
  providers: [ChangeFeedService, SqliteStrategy, TursoStrategy]
}).compile();

const sqlite = strategies.get(SqliteStrategy);

const turso = strategies.get(TursoStrategy);

const binding = {
  id: 1,
  provider: 'turso',
  // Nothing listens here, so every sync fails at once.
  url: 'http://127.0.0.1:1',
  token: 'token',
  database_name: 'library'
} as const;

test('Turso takes over a local library once it is bound, and keeps it', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/library.db';

  expect(await turso.serves(path)).toBe(false);

  const created = await sqlite.open(path);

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
  const library = await turso.open(dir.path + '/library.db');

  try {
    await library.orm.transaction(async (tx) => {
      await tx.insert(syncBinding).values(binding).run();
      await tx.insert(projects).values({ name: 'Own', created_at: 1n, updated_at: 1n }).run();
    });
    expect(await library.orm.select({ name: projects.name }).from(projects).all()).toEqual([
      { name: 'Own' }
    ]);
    await library.orm.transaction((tx) => tx.delete(projects).run());
    expect(await library.orm.select().from(projects).all()).toEqual([]);
  } finally {
    // Closing waits for the failed syncs, which stay contained.
    await library.close();
  }
});

test('a library on Turso refuses to be copied to a snapshot', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const library = await turso.open(dir.path + '/library.db');
  const target = dir.path + '/copy.sqlite';

  try {
    // A copy would carry Turso's change log, which the SQLite strategy cannot open.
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

  expect(await turso.serves(path)).toBe(false);
});
