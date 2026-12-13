import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from './files.ts';
import { projects } from './schema.ts';
import { LocalSqlite } from './sqlite-strategy.service.ts';
import type { SqliteStrategy } from './sqlite-strategy.service.ts';

test('plain SQLite serves the same repositories without a sync capability', async () => {
  const driver: SqliteStrategy = new LocalSqlite();
  const local = await driver.open(':memory:', 'library');

  try {
    expect(local.sync).toBeUndefined();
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
  } finally {
    await local.close();
  }
});

test('plain SQLite rejects a migrated library with a missing constraint', async () => {
  await using dir = await temporaryDirectory('study-local-');
  const path = dir.path + '/library.db';
  const driver = new LocalSqlite();
  const local = await driver.open(path);

  try {
    await local.orm.run(sql`DROP INDEX blocks_document_id_ordinal_unique`);
  } finally {
    await local.close();
  }

  await expect(driver.open(path)).rejects.toThrow('Unsupported snapshot schema');
});
