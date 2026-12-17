import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from '../../files.ts';
import { projects } from '../../schema.ts';
import { SqliteEngine } from '../sqlite/sqlite.engine.ts';

const engine = new SqliteEngine();

test('the SQLite engine rejects a migrated library with a missing constraint', async () => {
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

test('a copy is a library the SQLite engine opens on its own, within the size bound', async () => {
  await using dir = await temporaryDirectory('study-copy-');
  const local = await engine.open(dir.path + '/library.db');
  const target = dir.path + '/copy.sqlite';

  try {
    await local.orm
      .insert(projects)
      .values({ name: 'Copied', created_at: 1n, updated_at: 1n })
      .run();
    await local.copy(target, 64 * 1024 * 1024);
    // A second copy replaces the first.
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
