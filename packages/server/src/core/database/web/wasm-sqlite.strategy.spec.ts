import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { projects } from '../schema.ts';
import { WasmSqliteStrategy } from './wasm-sqlite.strategy.ts';
import { WasmSqlite } from './wasm-sqlite.ts';

const strategy = new WasmSqliteStrategy(new WasmSqlite());

test('the WASM strategy migrates a library and keeps integers, booleans and blobs exact', async () => {
  const library = await strategy.open(':memory:');
  // Beyond the integers a double holds exactly.
  const createdAt = 9007199254740993n;

  try {
    const stored = await library.orm.transaction(
      async (tx) => {
        await tx.insert(projects).values({ name: 'Exact', created_at: createdAt, updated_at: 1n });

        return tx.select().from(projects).where(eq(projects.created_at, createdAt)).get();
      },
      { behavior: 'immediate' }
    );

    expect(stored).toMatchObject({ name: 'Exact', created_at: createdAt, updated_at: 1n });
    expect(
      await library.orm.get(sql`SELECT ${true} AS flag, ${new Uint8Array([0, 255])} AS bytes`)
    ).toEqual({ flag: 1n, bytes: new Uint8Array([0, 255]) });
    expect(await library.orm.get(sql`PRAGMA foreign_keys`)).toEqual({ foreign_keys: 1n });
  } finally {
    await library.close();
  }
});

test('a failed transaction leaves the library unchanged', async () => {
  const library = await strategy.open(':memory:');

  try {
    await expect(
      library.orm.transaction(
        async (tx) => {
          await tx.insert(projects).values({ name: 'Lost', created_at: 1n, updated_at: 1n });

          throw new Error('abandoned');
        },
        { behavior: 'immediate' }
      )
    ).rejects.toThrow('abandoned');
    expect(await library.orm.select().from(projects).all()).toEqual([]);
  } finally {
    await library.close();
  }
});

test('a library past the size bound is not copied', async () => {
  const library = await strategy.open(':memory:');

  try {
    await expect(library.copy('/copy.sqlite', 1)).rejects.toThrow(RangeError);
  } finally {
    await library.close();
  }
});
