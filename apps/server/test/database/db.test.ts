import { eq, sql } from 'drizzle-orm';

import { Db } from '../../src/core/database/index.ts';
import type { DbTransaction } from '../../src/core/database/index.ts';
import {
  material_generation_scopes,
  projects,
  source_blobs,
  sources
} from '../../src/core/database/schema.ts';
import { test } from './database.fixture.ts';
import type { DatabaseAssert, DatabaseContext } from './database.fixture.ts';

async function fixture(
  { createTestDatabase }: Pick<DatabaseContext, 'createTestDatabase'>,
  run: (path: string) => void | Promise<void>
) {
  const location = await createTestDatabase();

  try {
    await run(location.path);
  } finally {
    await location.cleanup();
  }
}

const mode = async (path: string) => (await Bun.file(path).stat()).mode & 0o777;

function initialize(db: Db) {
  db.orm.run(sql`CREATE TABLE transaction_test (value TEXT NOT NULL)`);
}

function insert(db: Db | DbTransaction, value: string) {
  db.orm.run(sql`INSERT INTO transaction_test VALUES (${value})`);
}

function values(db: Db) {
  return db.orm
    .all<{ value: string }>(sql`SELECT value FROM transaction_test ORDER BY rowid`)
    .map((row) => row.value);
}

async function privateConnection(
  { assert: assertions, expect }: Pick<DatabaseContext, 'assert' | 'expect'>,
  path: string
) {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(path);

  try {
    assert.strictEqual(db.path, path);
    assert.strictEqual(db.orm.get(sql.raw('PRAGMA journal_mode'))?.journal_mode, 'wal');
    assert.strictEqual(db.orm.get(sql.raw('PRAGMA foreign_keys'))?.foreign_keys, 1n);
    assert.strictEqual(db.orm.get(sql.raw('PRAGMA busy_timeout'))?.timeout, 30000n);

    if (process.platform !== 'win32') assert.strictEqual(await mode(path), 0o600);

    initialize(db);
    db.transaction((tx) => insert(tx, 'persisted'));
  } finally {
    db.close();
  }

  if (process.platform !== 'win32') await Bun.$`chmod 644 ${path}`.quiet();

  const reopened = await Db.open(path);

  try {
    if (process.platform !== 'win32') assert.strictEqual(await mode(path), 0o600);

    expect(values(reopened)).toStrictEqual(['persisted']);
  } finally {
    reopened.close();
  }
}

async function nestedCommits(
  { assert: assertions, expect }: Pick<DatabaseContext, 'assert' | 'expect'>,
  path: string
) {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(path);

  try {
    initialize(db);
    const outside = db.orm;
    const marker = {};

    assert.strictEqual(
      db.transaction((outer) => {
        assert.notStrictEqual(outer.orm, outside);
        assert.strictEqual(
          outer.transaction((inner) => {
            assert.notStrictEqual(inner.orm, outer.orm);
            insert(inner, 'nested');

            return marker;
          }),
          marker
        );

        return 42;
      }),
      42
    );
    assert.strictEqual(db.orm, outside);
    assert.throws(
      () =>
        db.transaction((outer) => {
          insert(outer, 'outer rollback');
          outer.transaction((inner) => insert(inner, 'nested rollback'));

          throw new Error('stop');
        }),
      /stop/
    );
    expect(values(db)).toStrictEqual(['nested']);
  } finally {
    db.close();
  }
}

async function caughtNestedFailure(
  { assert: assertions, expect }: Pick<DatabaseContext, 'assert' | 'expect'>,
  path: string
) {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(path);

  try {
    initialize(db);
    db.transaction((outer) => {
      insert(outer, 'before');
      assert.throws(
        () =>
          outer.transaction((inner) => {
            insert(inner, 'discarded');

            throw new Error('nested failure');
          }),
        /nested failure/
      );
      insert(outer, 'after');
    });
    expect(values(db)).toStrictEqual(['before', 'after']);
  } finally {
    db.close();
  }
}

async function rejectedAsyncCallbacks(
  { assert: assertions, expect }: Pick<DatabaseContext, 'assert' | 'expect'>,
  path: string
) {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(path);

  try {
    initialize(db);
    let invoked = false;

    assert.throws(
      () =>
        db.transaction(async () => {
          invoked = true;
        }),
      TypeError
    );
    assert.strictEqual(invoked, false);

    // oxlint-disable-next-line unicorn/no-thenable -- Exercise rejection of thenable transaction callbacks.
    for (const thenable of [{ then() {} }, Object.assign(() => {}, { then() {} })]) {
      assert.throws(
        () =>
          db.transaction((tx) => {
            insert(tx, 'discarded');

            return thenable;
          }),
        TypeError
      );
    }

    expect(values(db)).toStrictEqual([]);
  } finally {
    db.close();
  }
}

function assertExpiredCommit(
  { assert: assertions }: Pick<DatabaseContext, 'assert'>,
  db: DbTransaction
) {
  const assert: DatabaseAssert = assertions;

  assert.throws(() => insert(db, 'late commit write'), /transaction scope has ended/);
}

function assertExpiredScope(
  { assert: assertions }: Pick<DatabaseContext, 'assert'>,
  db: DbTransaction
) {
  const assert: DatabaseAssert = assertions;

  assert.throws(() => insert(db, 'late write'), /transaction scope has ended/);
  assert.throws(() => db.transaction(() => {}), /transaction scope has ended/);
  assert.throws(
    () => db.exec("INSERT INTO transaction_test VALUES ('late raw write')"),
    /transaction scope has ended/
  );
}

test('opens a private WAL connection with foreign keys and a busy timeout, and persists across reopen', ({
  createTestDatabase,
  assert,
  expect
}) => fixture({ createTestDatabase }, (path) => privateConnection({ assert, expect }, path)));

test('refuses a database path that is a symbolic link', async ({ temporaryDirectory, expect }) => {
  await using folder = await temporaryDirectory({ prefix: 'study-link-' });
  const link = `${folder.path}/study.db`;

  if (process.platform !== 'win32') {
    await Bun.$`ln -s ${folder.path}/elsewhere.db ${link}`.quiet();
    await expect(Db.open(link)).rejects.toThrow(/symbolic link/);
  }

  expect(await Bun.file(`${folder.path}/elsewhere.db`).exists()).toBe(false);
});

test('opens an in-memory database and closes the underlying connection', async ({
  assert: assertions
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(':memory:');

  assert.strictEqual(db.orm.get(sql.raw('PRAGMA foreign_keys'))?.foreign_keys, 1n);
  db.close();
  assert.throws(() => db.exec('SELECT 1'), /closed/);
});

test('nested commits return callback values and roll back with the outer transaction', ({
  createTestDatabase,
  assert,
  expect
}) => fixture({ createTestDatabase }, (path) => nestedCommits({ assert, expect }, path)));

test('a caught nested failure rolls back its savepoint and preserves outer writes', ({
  createTestDatabase,
  assert,
  expect
}) => fixture({ createTestDatabase }, (path) => caughtNestedFailure({ assert, expect }, path)));

test('rejects native async callbacks before invocation and rolls back thenable callbacks', ({
  createTestDatabase,
  assert,
  expect
}) => fixture({ createTestDatabase }, (path) => rejectedAsyncCallbacks({ assert, expect }, path)));

async function expiredAsyncScopes({
  assert: assertions,
  expect
}: Pick<DatabaseContext, 'assert' | 'expect'>) {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(':memory:');

  try {
    initialize(db);
    let continuation!: Promise<void>;

    assert.throws(
      () =>
        db.transaction((tx) => {
          insert(tx, 'rolled back');
          continuation = Promise.resolve().then(() => assertExpiredScope({ assert }, tx));

          return continuation;
        }),
      TypeError
    );
    await continuation;
    expect(values(db)).toStrictEqual([]);
    db.transaction((tx) => {
      continuation = Promise.resolve().then(() => assertExpiredCommit({ assert }, tx));
      insert(tx, 'committed');
    });
    await continuation;
    expect(values(db)).toStrictEqual(['committed']);
  } finally {
    db.close();
  }
}

test('expired async scopes cannot use orm, raw SQL, or start transactions', expiredAsyncScopes);

test('relational queries preserve SQLite integers and stay inside their transaction', async ({
  databases,
  expect
}) => {
  const db = await (await databases()).open();
  const createdAt = 9007199254740993n;
  const [relations, find, query, prepared] = db.transaction(({ orm }) => {
    const project = orm
      .insert(projects)
      .values({ name: 'Relational fixture', created_at: 1n, updated_at: 1n })
      .returning({ id: projects.id })
      .get();
    const source = orm
      .insert(sources)
      .values({
        origin: 'attachment',
        kind: 'text',
        project_id: project.id,
        mime: 'text/plain',
        name: 'relational.txt',
        size_bytes: 1n,
        sha256: new Uint8Array(32),
        created_at: createdAt
      })
      .returning({ id: sources.id })
      .get();
    const relations = orm.query;
    const find = relations.sources.findFirst;
    const query = find({
      columns: { created_at: true },
      where: { id: source.id },
      with: { project: { columns: { name: true } } }
    });
    const prepared = query.prepare();

    expect(query.sync()).toStrictEqual({
      created_at: createdAt,
      project: { name: 'Relational fixture' }
    });

    return [relations, find, query, prepared] as const;
  });

  expect(() => relations.sources.findFirst()).toThrow('transaction scope has ended');
  expect(() => find()).toThrow('transaction scope has ended');
  expect(() => query.sync()).toThrow('transaction scope has ended');
  expect(() => prepared.execute().sync()).toThrow('transaction scope has ended');
});

test('binary columns read back as plain bytes', async ({ databases, expect }) => {
  const db = await (await databases()).open();
  const bytes = new Uint8Array([0, 1, 254, 255]);
  const source = db.orm
    .insert(sources)
    .values({
      origin: 'attachment',
      kind: 'text',
      mime: 'text/plain',
      name: 'bytes.txt',
      size_bytes: BigInt(bytes.length),
      sha256: new Uint8Array(32),
      created_at: 1n
    })
    .returning({ id: sources.id })
    .get();

  db.orm.insert(source_blobs).values({ source_id: source.id, bytes }).run();
  const row = db.orm.select().from(source_blobs).get()!;

  expect(Object.getPrototypeOf(row.bytes)).toBe(Uint8Array.prototype);
  expect(Array.from(row.bytes)).toEqual(Array.from(bytes));
});

test('boolean columns retain true and false alongside bigint integers across transactions and reopen', ({
  assert: assertions,
  expect,
  createTestDatabase
}: DatabaseContext) => {
  const assert: DatabaseAssert = assertions;

  return fixture({ createTestDatabase }, async (path) => {
    const db = await Db.open(path);

    try {
      db.exec(`INSERT INTO projects(id,name,created_at,updated_at) VALUES(1,'One',1,1);
        INSERT INTO material_generation_scopes(id,project_id,enabled,created_at,updated_at)
        VALUES('open',1,1,1,1),('closed',1,0,1,1),('retained',1,1,1,1)`);
      assert.strictEqual(
        db.orm
          .select()
          .from(material_generation_scopes)
          .where(eq(material_generation_scopes.id, 'open'))
          .get()?.enabled,
        true
      );
      assert.strictEqual(
        db.orm
          .select()
          .from(material_generation_scopes)
          .where(eq(material_generation_scopes.id, 'closed'))
          .get()?.enabled,
        false
      );
      db.transaction((tx) => {
        const row = tx.orm
          .update(material_generation_scopes)
          .set({ enabled: false, updated_at: 2n })
          .where(eq(material_generation_scopes.id, 'open'))
          .returning()
          .get();

        assert.strictEqual(row?.enabled, false);
        assert.strictEqual(row?.project_id, 1n);
      });
    } finally {
      db.close();
    }

    const reopened = await Db.open(path);

    try {
      const rows = reopened.orm.select().from(material_generation_scopes).all();

      assert.strictEqual(rows.length, 3);
      expect(Object.fromEntries(rows.map((row) => [row.id, row.enabled]))).toStrictEqual({
        open: false,
        closed: false,
        retained: true
      });
      assert.ok(rows.every((row) => row.project_id === 1n));
    } finally {
      reopened.close();
    }
  });
});

test('transaction capabilities expire after commit', ({
  assert: assertions,
  expect,
  createTestDatabase
}: DatabaseContext) => {
  const assert: DatabaseAssert = assertions;

  return fixture({ createTestDatabase }, async (path) => {
    const db = await Db.open(path);

    try {
      initialize(db);
      let escaped: { orm: typeof db.orm } | undefined;
      let escapedOrm: typeof db.orm | undefined;
      let escapedRun: (() => unknown) | undefined;

      db.transaction((tx) => {
        escaped = tx;
        escapedOrm = tx.orm;
        const run = tx.orm.run;

        escapedRun = () => run(sql`INSERT INTO transaction_test VALUES ('late method')`);
        tx.orm.run(sql`INSERT INTO transaction_test VALUES ('scoped')`);
      });
      assert.throws(
        () => escaped!.orm.run(sql`INSERT INTO transaction_test VALUES ('late')`),
        /transaction scope has ended/
      );
      assert.throws(
        () => escapedOrm!.run(sql`INSERT INTO transaction_test VALUES ('late')`),
        /transaction scope has ended/
      );
      assert.throws(() => escapedRun!(), /transaction scope has ended/);
      expect(values(db)).toStrictEqual(['scoped']);
    } finally {
      db.close();
    }
  });
});

test('SQLite cannot load extensions from SQL after vector setup', async ({
  assert: assertions
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(':memory:');

  try {
    assert.throws(() => db.orm.get(sql`SELECT load_extension('untrusted')`));
  } finally {
    db.close();
  }
});

test('root access cannot replace a transaction capability', ({
  assert: assertions,
  expect,
  createTestDatabase
}: DatabaseContext) => {
  const assert: DatabaseAssert = assertions;

  return fixture({ createTestDatabase }, async (path) => {
    const db = await Db.open(path);

    try {
      initialize(db);
      const root = db.orm;
      const writeRoot = () => root.run(sql`INSERT INTO transaction_test VALUES ('root')`);

      db.transaction((tx) => {
        assert.throws(writeRoot, /transaction capability/);
        tx.orm.run(sql`INSERT INTO transaction_test VALUES ('scoped')`);
      });
      expect(values(db)).toStrictEqual(['scoped']);
    } finally {
      db.close();
    }
  });
});

test('ORM-level transactions cannot bypass database capabilities', async ({
  assert: assertions
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(':memory:');
  let invoked = false;
  const bypass = (orm: Db['orm']) =>
    Reflect.apply(Reflect.get(orm, 'transaction'), orm, [
      () => {
        invoked = true;
      }
    ]);

  try {
    assert.throws(() => bypass(db.orm), /transaction capability/);
    db.transaction((tx) => {
      assert.throws(() => bypass(tx.orm), /transaction capability/);
    });
    assert.strictEqual(invoked, false);
  } finally {
    db.close();
  }
});

test('CTE APIs and builders expire with their transaction capability', async ({
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(':memory:');
  let lateWrite!: () => unknown;
  let lateQuery!: () => unknown;

  try {
    db.transaction((tx) => {
      const scoped = tx.orm.with();
      const query = scoped
        .insert(projects)
        .values({ name: 'late query', created_at: 1n, updated_at: 1n });

      lateWrite = () =>
        scoped
          .insert(projects)
          .values({ name: 'late write', created_at: 1n, updated_at: 1n })
          .run();
      lateQuery = () => query.run();
      scoped.insert(projects).values({ name: 'scoped', created_at: 1n, updated_at: 1n }).run();
    });
    assert.throws(lateWrite, /transaction scope has ended/);
    assert.throws(lateQuery, /transaction scope has ended/);
    expect(db.orm.select({ name: projects.name }).from(projects).all()).toStrictEqual([
      { name: 'scoped' }
    ]);
  } finally {
    db.close();
  }
});

test('captured root CTE APIs cannot execute inside a transaction', async ({
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(':memory:');

  try {
    const outside = db.orm.with();

    db.transaction(() => {
      assert.throws(
        () =>
          outside.insert(projects).values({ name: 'root', created_at: 1n, updated_at: 1n }).run(),
        /transaction capability/
      );
    });
    expect(db.orm.select({ name: projects.name }).from(projects).all()).toStrictEqual([]);
  } finally {
    db.close();
  }
});
