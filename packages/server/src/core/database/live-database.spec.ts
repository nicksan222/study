import { expect, test } from 'vite-plus/test';

import { Db } from './db.ts';
import { temporaryDirectory } from './files.ts';
import { LiveDatabase } from './live-database.ts';
import { projects } from './schema.ts';
import { LocalSqlite } from './sqlite-strategy.service.ts';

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
