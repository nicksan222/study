import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from '../files.ts';
import { projects } from '../schema.ts';
import { LocalEngine } from './local.engine.ts';

const engine = new LocalEngine();

test('plain SQLite serves the same repositories through the async interface', async () => {
  const local = await engine.open(':memory:');

  try {
    const row = await local.orm.transaction(async (tx) =>
      tx
        .insert(projects)
        .values({ name: 'Local', created_at: 1n, updated_at: 1n })
        .returning()
        .get()
    );

    expect(row?.id).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
    expect(await local.orm.select().from(projects).get()).toEqual(row);
    expect(await local.orm.select().from(projects).all()).toEqual([row]);
    expect(await local.orm.all(sql`SELECT name FROM projects`)).toEqual([{ name: 'Local' }]);
    expect(await local.orm.get(sql`SELECT name FROM projects`)).toEqual({ name: 'Local' });
    expect(await local.sync()).toEqual({ pulled: false });
  } finally {
    await local.close();
  }
});

test('plain SQLite rejects a migrated library with a missing constraint', async () => {
  await using dir = await temporaryDirectory('study-local-');
  const path = dir.path + '/library.db';
  const local = await engine.open(path);

  try {
    await local.orm.run(sql`DROP INDEX blocks_document_id_ordinal_unique`);
  } finally {
    await local.close();
  }

  await expect(engine.open(path)).rejects.toThrow('Unsupported snapshot schema');
});

test('a copy is a library the local engine opens on its own, within the size bound', async () => {
  await using dir = await temporaryDirectory('study-copy-');
  const local = await engine.open(dir.path + '/library.db');
  const target = dir.path + '/copy.sqlite';

  try {
    await local.orm
      .insert(projects)
      .values({ name: 'Copied', created_at: 1n, updated_at: 1n })
      .run();
    await local.copy(target, 64 * 1024 * 1024);

    const copied = await engine.open(target);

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
