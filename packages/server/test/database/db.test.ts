import { eq, sql } from 'drizzle-orm';

import { Db } from '../../src/core/database/index.ts';
import type { DbTransaction } from '../../src/core/database/index.ts';
import {
  material_generation_scopes,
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

async function rejectedAsyncCallbacks(
  { assert: assertions, expect }: Pick<DatabaseContext, 'assert' | 'expect'>,
  path: string
) {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(path);

  try {
    initialize(db);

    /* oxlint-disable unicorn/no-thenable -- Exercise rejection of thenable transaction callbacks. */
    for (const thenable of [
      Promise.resolve(),
      { then() {} },
      Object.assign(() => {}, { then() {} })
    ]) {
      /* oxlint-enable unicorn/no-thenable */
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

test('rolls back promise and thenable transaction callbacks', ({
  createTestDatabase,
  assert,
  expect
}) => fixture({ createTestDatabase }, (path) => rejectedAsyncCallbacks({ assert, expect }, path)));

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

test('SQLite connections disable SQL extension loading', async ({ assert: assertions }) => {
  const assert: DatabaseAssert = assertions;

  const db = await Db.open(':memory:');

  try {
    assert.throws(() => db.orm.get(sql`SELECT load_extension('untrusted')`));
  } finally {
    db.close();
  }
});
