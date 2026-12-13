import { expect, test } from 'vite-plus/test';

import { Db } from './db.ts';
import { temporaryDirectory } from './files.ts';
import { sql } from './index.ts';
import { LiveDatabase } from './live-database.ts';
import { projects } from './schema.ts';
import { Turso } from './turso.ts';

const driver = new Turso();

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

test('Turso compiles all trigger bodies when it prepares their writes', async () => {
  const db = await LiveDatabase.open(':memory:', driver);

  try {
    await db.transaction(async ({ orm }) => {
      // CREATE TRIGGER accepts unsupported expressions. EXPLAIN catches reserved OLD aliases
      // and compound subqueries when the matching statement is planned, without changing rows.
      const tables = await orm.all<{ name: string }>(
        sql`SELECT DISTINCT tbl_name AS name FROM sqlite_schema WHERE type='trigger'`
      );

      expect(tables.map(({ name }) => name)).toContain('page_inputs');

      for (const { name } of tables) {
        const table = sql.identifier(name);
        const columns = await orm.all<{ name: string }>(sql`PRAGMA table_info(${table})`);
        const assignments = columns.map(
          ({ name: column }) => sql`${sql.identifier(column)}=${sql.identifier(column)}`
        );

        await orm.get(sql`EXPLAIN INSERT INTO ${table} DEFAULT VALUES`);
        await orm.get(sql`EXPLAIN UPDATE ${table} SET ${sql.join(assignments, sql`,`)}`);
        await orm.get(sql`EXPLAIN DELETE FROM ${table}`);
      }
    });
  } finally {
    await db.close();
  }
});

test('existing SQLite rows stay readable and cannot be overwritten by an unseeded pull', async () => {
  await using directory = await temporaryDirectory('study-legacy-');
  const path = directory.path + '/library.db';
  const original = await Db.open(path);
  const project = original.orm
    .insert(projects)
    .values({ name: 'Before upgrade', created_at: 1n, updated_at: 1n })
    .returning()
    .get();

  original.close();
  let requests = 0;
  await using server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch() {
      requests++;

      return new Response(null, { status: 400 });
    }
  });
  const reader = await LiveDatabase.open(path, driver);

  try {
    expect(reader.supportsSync).toBe(false);
    expect(
      await reader.transaction((tx) =>
        tx.orm.get(sql`SELECT name FROM sqlite_schema WHERE name='turso_cdc'`)
      )
    ).toBeUndefined();
    await expect(reader.sync({ url: server.url.origin, authToken: 'unused' })).rejects.toThrow(
      'full initial upload'
    );
    expect(requests).toBe(0);
    expect(await reader.transaction((tx) => tx.orm.select().from(projects).get())).toEqual(project);
  } finally {
    await reader.close();
  }
});

test('device credentials have no replication change log', async () => {
  await using directory = await temporaryDirectory('study-private-');
  const device = await LiveDatabase.openDevice(directory.path + '/library.db', driver);

  try {
    expect(
      await device.transaction((tx) =>
        tx.orm.get(sql`SELECT name FROM sqlite_schema WHERE name='turso_cdc'`)
      )
    ).toBeUndefined();
  } finally {
    await device.close();
  }
});
