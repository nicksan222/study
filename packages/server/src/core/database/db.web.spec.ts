import { sql } from 'drizzle-orm';

import type { Db } from './db.ts';

/** Everything a caller can observe from one pass through the connection owner. */
async function exercise(open: (typeof Db)['open']) {
  const db = await open(':memory:');

  try {
    db.exec('CREATE TABLE web_spec (id INTEGER PRIMARY KEY, value TEXT NOT NULL, flag INTEGER)');
    db.transaction((tx) => {
      tx.orm.run(sql`INSERT INTO web_spec (value, flag) VALUES (${'kept'}, ${true})`);

      expect(() =>
        tx.transaction((nested) => {
          nested.orm.run(sql`INSERT INTO web_spec (value) VALUES (${'dropped'})`);

          throw new Error('nested');
        })
      ).toThrow('nested');
    });

    const retained = db.orm
      .select({ value: sql<string>`value` })
      .from(sql`web_spec`)
      .prepare();
    const before = retained.all();
    const fingerprint = db.contentIdentity();

    expect(retained.all()).toEqual(before);
    expect(before).toEqual([{ value: 'kept' }]);

    return {
      schema: db.schemaIdentity(),
      fingerprinted: fingerprint === db.contentIdentity(),
      rows: db.orm.all(sql`SELECT id, value, flag FROM web_spec`),
      foreignKeys: db.orm.get(sql.raw('PRAGMA foreign_keys'))
    };
  } finally {
    db.close();
  }
}

describe('Db on the WebAssembly build of SQLite', () => {
  afterEach(() => {
    vi.doUnmock('./sqlite-runtime.ts');
    vi.resetModules();
  });

  it('migrates, writes and reads a database as it does on the Bun driver', async () => {
    const onBun = await exercise((await import('./db.ts')).Db.open);

    // The web bundle supplies the WebAssembly engine in place of the runtime module the same way.
    vi.doMock('./sqlite-runtime.ts', async () => ({
      openSqlite: (await import('./sqlite-runtime.web.ts')).openWebSqlite
    }));
    vi.resetModules();

    const onWeb = await exercise((await import('./db.ts')).Db.open);

    expect(onWeb.rows).toEqual([{ id: 1n, value: 'kept', flag: 1n }]);
    expect(onWeb.fingerprinted).toBe(true);
    expect(onWeb).toEqual(onBun);
  });
});
