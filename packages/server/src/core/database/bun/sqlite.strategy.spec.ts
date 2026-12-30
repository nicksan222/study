import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { projects } from '../schema.ts';
import { librarySize, reclaimSpace } from '../strategies/library-size.ts';
import { temporaryDirectory } from './files.ts';
import { SqliteStrategy } from './sqlite.strategy.ts';

const sqliteStrategy = new SqliteStrategy();

test('the SQLite strategy rejects a migrated library with a missing constraint', async () => {
  await using dir = await temporaryDirectory('study-local-');
  const path = dir.path + '/library.db';
  const local = await sqliteStrategy.open(path);

  try {
    await local.orm.run(sql`DROP INDEX blocks_document_id_ordinal_unique`);
  } finally {
    await local.close();
  }

  await expect(sqliteStrategy.open(path)).rejects.toThrow('Unsupported snapshot schema');
});

test('a copy is a library the SQLite strategy opens on its own, within the size bound', async () => {
  await using dir = await temporaryDirectory('study-copy-');
  const local = await sqliteStrategy.open(dir.path + '/library.db');
  const target = dir.path + '/copy.sqlite';

  try {
    await local.orm
      .insert(projects)
      .values({ name: 'Copied', created_at: 1n, updated_at: 1n })
      .run();
    await local.copy(target, 64 * 1024 * 1024);
    // A second copy replaces the first.
    await local.copy(target, 64 * 1024 * 1024);

    const copied = await sqliteStrategy.open(target);

    try {
      expect(await copied.orm.select({ name: projects.name }).from(projects).all()).toEqual([
        { name: 'Copied' }
      ]);
    } finally {
      await copied.close();
    }

    await expect(local.copy(target, 1)).rejects.toThrow('size bound');
    expect(await Bun.file(target).exists()).toBe(true);
  } finally {
    await local.close();
  }
});

test('the SQLite strategy distinguishes an empty result from a row containing SQL null', async () => {
  const local = await sqliteStrategy.open(':memory:');

  try {
    const row = (present: number) => local.orm.get(sql`SELECT NULL AS value WHERE ${present}`);

    expect(await row(0)).toBeUndefined();
    expect(await row(1)).toEqual({ value: null });
    expect(await local.orm.select({ id: projects.id }).from(projects).get()).toBeUndefined();
    expect(
      await local.orm.insert(projects).values({ name: 'One', created_at: 1n, updated_at: 1n }).run()
    ).toMatchObject({ changes: 1 });
    expect(await local.orm.select({ name: projects.name }).from(projects).all()).toEqual([
      { name: 'One' }
    ]);
  } finally {
    await local.close();
  }
});

test('the SQLite strategy commits, rolls back and reads raw values exactly', async () => {
  await using dir = await temporaryDirectory('study-strategy-');
  const library = await sqliteStrategy.open(dir.path + '/library.db');

  try {
    const row = await library.orm.transaction(async (tx) =>
      tx.insert(projects).values({ name: 'Kept', created_at: 1n, updated_at: 1n }).returning().get()
    );

    await expect(
      library.orm.transaction(async (tx) => {
        await tx.insert(projects).values({ name: 'Undone', created_at: 2n, updated_at: 2n }).run();

        throw new Error('Undo');
      })
    ).rejects.toThrow('Undo');

    expect(row?.id).toBe(1n);
    expect(await library.orm.select().from(projects).get()).toEqual(row);
    expect(await library.orm.select().from(projects).all()).toEqual([row]);
    expect(await library.orm.all(sql`SELECT name FROM projects`)).toEqual([{ name: 'Kept' }]);
    expect(
      await library.orm.get(sql`SELECT x'0102' AS bytes, ${true} AS flag, ${2n ** 60n} AS big`)
    ).toEqual({ bytes: new Uint8Array([1, 2]), flag: 1n, big: 2n ** 60n });
  } finally {
    await library.close();
  }
});

test('a library gives back the space of large deleted content, and leaves a little of it alone', async () => {
  await using dir = await temporaryDirectory('study-space-');
  const local = await sqliteStrategy.open(dir.path + '/library.db');
  const grow = async (bytes: number) => {
    await local.orm.run(sql`CREATE TABLE large (content BLOB)`);
    await local.orm.run(sql`INSERT INTO large VALUES (zeroblob(${bytes}))`);
    await local.orm.run(sql`DROP TABLE large`);

    return librarySize(local.orm);
  };

  try {
    const small = await grow(1024 * 1024);

    await reclaimSpace(local.orm);
    expect(await librarySize(local.orm)).toBe(small);

    expect(await grow(65 * 1024 * 1024)).toBeGreaterThan(65 * 1024 * 1024);
    await reclaimSpace(local.orm);
    expect(await librarySize(local.orm)).toBeLessThanOrEqual(small);
  } finally {
    await local.close();
  }
});
