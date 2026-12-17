import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from '../files.ts';
import { projects } from '../schema.ts';
import { selectDatabaseStrategy } from './database.strategy.ts';
import type { DatabaseStrategy } from './database.strategy.ts';
import { sqliteStrategy } from './sqlite/sqlite.strategy.ts';
import { tursoStrategy } from './turso/turso.strategy.ts';

const strategies: [string, DatabaseStrategy][] = [
  ['sqlite', sqliteStrategy],
  ['turso', tursoStrategy]
];

test('a new library is served by SQLite', async () => {
  await using dir = await temporaryDirectory('study-strategy-');

  expect(await selectDatabaseStrategy(dir.path + '/library.db')).toBe(sqliteStrategy);
  await expect(selectDatabaseStrategy(dir.path + '/library.db', [])).rejects.toThrow(
    'No database strategy'
  );
});

test.for(strategies)('the %s strategy serves the library the same way', async ([, strategy]) => {
  await using dir = await temporaryDirectory('study-strategy-');
  const library = await strategy.open(dir.path + '/library.db', () => {});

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
    expect(await library.orm.get(sql`SELECT name FROM projects`)).toEqual({ name: 'Kept' });
    expect(await library.orm.get(sql`SELECT name FROM projects WHERE name = ${'None'}`)).toBe(
      undefined
    );
    const raw = await library.orm.get<{ bytes: Uint8Array; flag: bigint; big: bigint }>(
      sql`SELECT x'0102' AS bytes, ${true} AS flag, ${2n ** 60n} AS big`
    );

    // Unmapped blobs are bytes on every strategy; Turso's are the Node subclass of them.
    expect({ ...raw, bytes: Array.from(raw?.bytes ?? []) }).toEqual({
      bytes: [1, 2],
      flag: 1n,
      big: 2n ** 60n
    });
  } finally {
    await library.close();
  }
});
