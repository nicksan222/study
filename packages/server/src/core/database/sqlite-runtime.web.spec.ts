import type { SqliteConnection } from './sqlite-connection.ts';
import { openSqlite } from './sqlite-runtime.ts';
import { openWebSqlite } from './sqlite-runtime.web.ts';

const engines = [
  ['Bun driver', openSqlite],
  ['WebAssembly build', openWebSqlite]
] as const;

describe.each(engines)('SQLite connection on the %s', (_name, open) => {
  let sqlite: SqliteConnection;

  beforeEach(async () => {
    sqlite = await open(':memory:');
    sqlite.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER, r REAL, s TEXT, b BLOB)');
  });

  afterEach(() => sqlite.close(true));

  function insert(...values: [bigint | number, number, string | null, Uint8Array | null]) {
    return sqlite.query('INSERT INTO t (n, r, s, b) VALUES (?, ?, ?, ?)').run(...values);
  }

  it('reports the change count and the inserted row id of a write', () => {
    expect(insert(1n, 1.5, 'a', new Uint8Array([1, 2]))).toEqual({
      changes: 1,
      lastInsertRowid: 1n
    });
    expect(insert(2n, 2, null, null)).toEqual({ changes: 1, lastInsertRowid: 2n });
    expect(sqlite.query('UPDATE t SET n = n').run()).toEqual({ changes: 2, lastInsertRowid: 2n });
  });

  it('reads integers as bigint and leaves the other storage classes as they are', () => {
    insert(9007199254740993n, 1.5, 'a', new Uint8Array([1, 2]));
    insert(2, 2, null, null);

    const rows = sqlite.query('SELECT * FROM t ORDER BY id').all();

    expect(rows).toEqual([
      { id: 1n, n: 9007199254740993n, r: 1.5, s: 'a', b: new Uint8Array([1, 2]) },
      { id: 2n, n: 2n, r: 2, s: null, b: null }
    ]);
    expect(sqlite.query('SELECT 1.0 AS f, 2 AS i, ? AS flag').get(true)).toEqual({
      f: 1,
      i: 2n,
      flag: 1n
    });
  });

  it('returns rows as objects, as arrays, or one at a time', () => {
    insert(1n, 1.5, 'a', null);

    const byId = sqlite.query('SELECT id, s FROM t WHERE id = ?');

    expect(byId.get(1n)).toEqual({ id: 1n, s: 'a' });
    expect(byId.get(99n)).toBeNull();
    expect(byId.values(1n)).toEqual([[1n, 'a']]);
    expect(byId.all(99n)).toEqual([]);
    expect(sqlite.query('SELECT 1 AS a, 2 AS a').values()).toEqual([[1n, 2n]]);
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect([...sqlite.prepare('SELECT s FROM t').iterate()]).toEqual([{ s: 'a' }]);
  });

  it('stops at the first row and releases the cursor on early return', () => {
    // Stepping past the first row raises integer overflow.
    const statement = sqlite.prepare('SELECT ? AS n UNION ALL SELECT abs(-9223372036854775808)');

    expect(statement.get(1)).toEqual({ n: 1n });

    for (const row of statement.iterate(2)) {
      expect(row).toEqual({ n: 2n });
      break;
    }

    expect(() => statement.all(3)).toThrow('integer overflow');
    expect(statement.get(4)).toEqual({ n: 4n });
  });

  it('streams a large recursive result and permits a second execution', () => {
    const statement = sqlite.prepare(
      'WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < ?) SELECT n FROM seq'
    );
    let count = 0;

    for (const row of statement.iterate(10000)) {
      count++;

      if (row.n !== BigInt(count)) throw new Error('Rows out of order');
    }

    expect(count).toBe(10000);
    expect(statement.values(2)).toEqual([[1n], [2n]]);
  });

  it('commits a transaction that returns and rolls back one that throws', () => {
    insert(1n, 1, 'kept', null);

    const clear = sqlite.transaction((fail: boolean) => {
      sqlite.exec('DELETE FROM t');

      if (fail) throw new Error('stop');

      return 'cleared';
    });
    const count = () => sqlite.query('SELECT count(*) AS c FROM t').get();

    expect(() => clear(true)).toThrow('stop');
    expect(count()).toEqual({ c: 1n });
    expect(clear.immediate(false)).toBe('cleared');
    expect(count()).toEqual({ c: 0n });
  });

  it('keeps the outer transaction when a nested one rolls back', () => {
    const inner = sqlite.transaction(() => {
      insert(2n, 2, 'inner', null);

      throw new Error('inner');
    });
    const outer = sqlite.transaction(() => {
      insert(1n, 1, 'outer', null);
      expect(inner).toThrow('inner');
    });

    outer();

    expect(sqlite.query('SELECT s FROM t').values()).toEqual([['outer']]);
  });

  it('nests transactions again after a commit fails', () => {
    sqlite.exec(
      'CREATE TABLE parent (id INTEGER PRIMARY KEY); CREATE TABLE child (parent INTEGER REFERENCES parent (id) DEFERRABLE INITIALLY DEFERRED)'
    );
    sqlite.exec('PRAGMA foreign_keys = ON');

    const orphan = sqlite.transaction(() => {
      sqlite.exec('INSERT INTO child VALUES (1)');
    });
    const inner = sqlite.transaction(() => {
      insert(2n, 2, 'inner', null);
    });
    const outer = sqlite.transaction(() => {
      insert(1n, 1, 'outer', null);
      inner();
    });

    expect(orphan).toThrow('FOREIGN KEY constraint failed');
    outer();

    expect(sqlite.query('SELECT count(*) FROM child').values()).toEqual([[0n]]);
    expect(sqlite.query('SELECT s FROM t ORDER BY s').values()).toEqual([['inner'], ['outer']]);
  });

  it('raises failures with the SQLite result code the error classifier reads', () => {
    insert(1n, 1, 'a', null);

    expect(() => sqlite.exec('INSERT INTO t (id) VALUES (1)')).toThrow(
      expect.objectContaining({
        message: 'UNIQUE constraint failed: t.id',
        code: 'SQLITE_CONSTRAINT_PRIMARYKEY',
        errno: 1555
      })
    );
    expect(() => sqlite.query('SELECT * FROM missing')).toThrow(
      expect.objectContaining({ message: 'no such table: missing', code: 'SQLITE_ERROR', errno: 1 })
    );
    expect(() => insert(1n, 1, 'a', null)).not.toThrow();
  });

  it('serializes the database as a SQLite file image', () => {
    const pragma = (name: 'page_size' | 'page_count') => {
      const value = sqlite.query(`PRAGMA ${name}`).get()?.[name];

      if (typeof value !== 'bigint') throw new TypeError(name);

      return value;
    };

    insert(1n, 1, 'a', null);

    const image = sqlite.serialize();

    expect(new TextDecoder().decode(image.subarray(0, 15))).toBe('SQLite format 3');
    expect(BigInt(image.byteLength)).toBe(pragma('page_size') * pragma('page_count'));
  });
});

it('bounds idle WASM statements without invalidating retained queries or active cursors', async () => {
  const sqlite = await openWebSqlite(':memory:');

  try {
    const retained = sqlite.query('SELECT ? AS n');
    const active = sqlite.query('SELECT ? AS n UNION ALL SELECT ?');
    const rows = active.iterate(1, 2);

    expect(rows.next()).toEqual({ done: false, value: { n: 1n } });

    for (let i = 0; i < 500; i++) sqlite.query(`SELECT ${i}`).get();

    expect(sqlite.handle.openStatementCount()).toBeLessThanOrEqual(101);
    expect(retained.get(3)).toEqual({ n: 3n });
    expect(active.get(4, 5)).toEqual({ n: 4n });
    expect([...rows]).toEqual([{ n: 2n }]);
    expect(sqlite.handle.openStatementCount()).toBeLessThanOrEqual(100);
  } finally {
    sqlite.close();
  }
});

it('releases WASM cursors on break, failure and connection close', async () => {
  const sqlite = await openWebSqlite(':memory:');
  const statement = sqlite.query('SELECT ? AS n UNION ALL SELECT abs(-9223372036854775808)');
  const rows = statement.iterate(3);

  try {
    expect(statement.get(1)).toEqual({ n: 1n });
    expect(() => statement.all(2)).toThrow('integer overflow');
    expect(sqlite.handle.openStatementCount()).toBe(0);
    expect(rows.next()).toEqual({ done: false, value: { n: 3n } });
  } finally {
    sqlite.close();
  }

  expect(rows.return()).toEqual({ done: true, value: undefined });
  expect(() => statement.get(4)).toThrow();
});
