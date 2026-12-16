import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { Db } from './db.ts';
import { temporaryDirectory } from './files.ts';
import { LiveDatabase, LocalSqlite } from './live-database.ts';
import { projects } from './schema.ts';

const driver = new LocalSqlite();

test('unfinished savepoints roll back before the next reader enters', async () => {
  const db = await LiveDatabase.open(':memory:', driver);
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();

  try {
    const transaction = db.transaction((tx) => {
      void tx.transaction(async (nested) => {
        await nested.orm
          .insert(projects)
          .values({ name: 'Unfinished', created_at: 1n, updated_at: 1n });
        entered.resolve();
        await finish.promise;
      });
    });
    const read = db.transaction((tx) => tx.orm.select().from(projects).all());

    await entered.promise;
    finish.resolve();
    await expect(transaction).rejects.toThrow('unfinished database operations');
    expect(await read).toEqual([]);
  } finally {
    finish.resolve();
    await db.close();
  }
});

test('a query started with then must finish before the transaction returns', async () => {
  const db = await LiveDatabase.open(':memory:', driver);

  try {
    await expect(
      db.transaction((tx) => {
        void tx.orm
          .insert(projects)
          .values({ name: 'Unfinished query', created_at: 1n, updated_at: 1n })
          .then(() => {});
      })
    ).rejects.toThrow('unfinished database operations');
    expect(await db.transaction((tx) => tx.orm.select().from(projects).all())).toEqual([]);
  } finally {
    await db.close();
  }
});

test('a nested savepoint excludes sibling transactions and captured parent queries', async () => {
  const db = await LiveDatabase.open(':memory:', driver);
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();

  try {
    await db.transaction(async (parent) => {
      const read = parent.orm.select().from(projects);
      const next = () => 'Next';
      const child = parent.transaction(async (nested) => {
        await nested.orm.insert(projects).values({ name: 'Keep', created_at: 1n, updated_at: 1n });
        entered.resolve();
        await finish.promise;
      });

      try {
        await entered.promise;
        expect(() => parent.transaction(next)).toThrow('active nested scope');
        expect(() => read.all()).toThrow('active nested scope');
      } finally {
        finish.resolve();
        await child;
      }

      await expect(parent.transaction(next)).resolves.toBe('Next');
    });

    expect(await db.transaction((tx) => tx.orm.select().from(projects).all())).toMatchObject([
      { name: 'Keep' }
    ]);
  } finally {
    finish.resolve();
    await db.close();
  }
});

test('copy writes the committed library and refuses copies past the size bound', async () => {
  await using directory = await temporaryDirectory('study-copy-');
  const db = await LiveDatabase.open(directory.path + '/library.db', driver);
  const copy = directory.path + '/copy.sqlite';

  try {
    await db.transaction((tx) =>
      tx.orm.insert(projects).values({ name: 'Copied', created_at: 1n, updated_at: 1n }).run()
    );
    await db.copy(copy, 64 * 1024 * 1024);

    const copied = await Db.openSnapshot(copy);

    try {
      expect(copied.orm.select({ name: projects.name }).from(projects).all()).toEqual([
        { name: 'Copied' }
      ]);
    } finally {
      copied.close();
    }

    await expect(db.copy(copy, 1)).rejects.toThrow('size bound');
  } finally {
    await db.close();
  }
});

test('plain SQLite serves the same repositories through the async interface', async () => {
  const local = await driver.open(':memory:');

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
  } finally {
    await local.close();
  }
});

test('plain SQLite rejects a migrated library with a missing constraint', async () => {
  await using dir = await temporaryDirectory('study-local-');
  const path = dir.path + '/library.db';
  const local = await driver.open(path);

  try {
    await local.orm.run(sql`DROP INDEX blocks_document_id_ordinal_unique`);
  } finally {
    await local.close();
  }

  await expect(driver.open(path)).rejects.toThrow('Unsupported snapshot schema');
});
