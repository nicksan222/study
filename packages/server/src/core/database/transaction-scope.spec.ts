import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { SqliteEngine } from './engines/sqlite/sqlite.engine.ts';
import { projects } from './schema.ts';
import { inTransaction } from './transaction-scope.ts';
import type { LiveTransaction } from './transaction-scope.ts';

const open = async () => {
  const handle = await new SqliteEngine().open(':memory:');

  return {
    transaction: <T>(work: (tx: LiveTransaction) => T | Promise<T>) =>
      handle.orm.transaction((tx) => inTransaction(tx, work), { behavior: 'immediate' }),
    close: () => handle.close()
  };
};

const names = (tx: LiveTransaction) =>
  tx.orm.select({ name: projects.name }).from(projects).orderBy(projects.name).all();

const project = (tx: LiveTransaction, name: string) =>
  tx.orm.insert(projects).values({ name, created_at: 1n, updated_at: 1n }).run();

test('a query started with then must finish before the transaction returns', async () => {
  const db = await open();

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
  const db = await open();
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

test('savepoints return their value, roll back alone when caught and with their parent', async () => {
  const db = await open();

  try {
    const value = await db.transaction(async (tx) => {
      await project(tx, 'Before');
      await expect(
        tx.transaction(async (nested) => {
          await project(nested, 'Discarded');

          throw new Error('nested failure');
        })
      ).rejects.toThrow('nested failure');

      return tx.transaction(async (nested) => {
        await project(nested, 'Nested');

        return 42;
      });
    });

    await expect(
      db.transaction(async (tx) => {
        await tx.transaction((nested) => project(nested, 'Rolled back'));

        throw new Error('stop');
      })
    ).rejects.toThrow('stop');

    expect(value).toBe(42);
    expect(await db.transaction(names)).toEqual([{ name: 'Before' }, { name: 'Nested' }]);
  } finally {
    await db.close();
  }
});

test('a scope and everything reached through it expire when its callback settles', async () => {
  const db = await open();

  try {
    const escaped = await db.transaction(async (tx) => {
      const orm = tx.orm;
      const relations = orm.query;
      const find = relations.projects.findFirst;
      const query = find({ columns: { name: true } });
      const scoped = orm.with();
      const insert = scoped
        .insert(projects)
        .values({ name: 'Late', created_at: 1n, updated_at: 1n });

      await project(tx, 'Scoped');
      expect(await query).toEqual({ name: 'Scoped' });

      return { tx, orm, run: orm.run, relations, find, query, scoped, insert };
    });
    const late = [
      () => escaped.tx.orm,
      () => escaped.tx.transaction(() => {}),
      () => escaped.orm.select().from(projects),
      () => escaped.run(sql`DELETE FROM projects`),
      () => escaped.relations.projects.findFirst(),
      () => escaped.find(),
      () => escaped.query.then(),
      () => escaped.scoped.insert(projects),
      () => escaped.insert.run()
    ];

    for (const use of late) expect(use).toThrow('transaction scope has ended');

    expect(await db.transaction(names)).toEqual([{ name: 'Scoped' }]);
  } finally {
    await db.close();
  }
});

test('the ORM transaction method cannot open a scope beside the capability', async () => {
  const db = await open();

  try {
    await db.transaction((tx) => {
      expect(() => Reflect.get(tx.orm, 'transaction')).toThrow('transaction capability');
    });
  } finally {
    await db.close();
  }
});
