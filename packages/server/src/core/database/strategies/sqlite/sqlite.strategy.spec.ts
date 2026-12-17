import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from '../../files.ts';
import { projects } from '../../schema.ts';
import { sqliteStrategy } from './sqlite.strategy.ts';

const unchanged = () => {};

test('the SQLite strategy rejects a migrated library with a missing constraint', async () => {
  await using dir = await temporaryDirectory('study-local-');
  const path = dir.path + '/library.db';
  const local = await sqliteStrategy.open(path, unchanged);

  try {
    await local.orm.run(sql`DROP INDEX blocks_document_id_ordinal_unique`);
  } finally {
    await local.close();
  }

  await expect(sqliteStrategy.open(path, unchanged)).rejects.toThrow('Unsupported snapshot schema');
});

test('a copy is a library the SQLite strategy opens on its own, within the size bound', async () => {
  await using dir = await temporaryDirectory('study-copy-');
  const local = await sqliteStrategy.open(dir.path + '/library.db', unchanged);
  const target = dir.path + '/copy.sqlite';

  try {
    await local.orm
      .insert(projects)
      .values({ name: 'Copied', created_at: 1n, updated_at: 1n })
      .run();
    await local.copy(target, 64 * 1024 * 1024);
    // A second copy replaces the first.
    await local.copy(target, 64 * 1024 * 1024);

    const copied = await sqliteStrategy.open(target, unchanged);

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
  const local = await sqliteStrategy.open(':memory:', unchanged);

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
