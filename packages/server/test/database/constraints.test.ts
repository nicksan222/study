import { versionIdSchema } from '@study/server/api';
import { eq, sql } from 'drizzle-orm';

import { Db } from '#core/database/bun';

import * as schema from '../../src/core/database/schema.ts';
import { test } from './database.fixture.ts';
import type { DatabaseAssert, DatabaseContext } from './database.fixture.ts';

function assertThrowsMatching(
  { assert: assertions }: Pick<DatabaseContext, 'assert'>,
  run: () => unknown,
  matches: (error: unknown) => boolean
) {
  const assert: DatabaseAssert = assertions;

  try {
    run();
  } catch (error) {
    assert.ok(matches(error), 'Thrown error did not match');

    return;
  }

  assert.fail('Expected function to throw');
}

type Databases = () => Promise<{ open(): Promise<Db> }>;

async function newDb(databases: Databases) {
  const location = await databases();
  const connection = await location.open();

  return seed(connection.orm);
}

function seed(db: Db['orm']) {
  db.insert(schema.projects)
    .values({ name: 'P', created_at: 1n, updated_at: 1n })
    .returning()
    .get();
  const source = db
    .insert(schema.sources)
    .values({
      origin: 'note',
      kind: 'note',
      mime: 'text/plain',
      name: 'N',
      size_bytes: 1n,
      sha256: new Uint8Array(32),
      created_at: 1n
    })
    .returning()
    .get();
  const document = db
    .insert(schema.content_snapshots)
    .values({ source_id: source.id, extractor_version: 0n, meta: '{}', created_at: 1n })
    .returning()
    .get();
  const note = db
    .insert(schema.notes)
    .values({
      title: 'S',
      title_source: 'user',
      created_at: 1n,
      updated_at: 1n
    })
    .returning()
    .get();
  const message = db
    .insert(schema.messages)
    .values({ note_id: note.id, role: 'assistant', created_at: 1n })
    .returning()
    .get();
  const version = db
    .insert(schema.message_versions)
    .values({
      message_id: message.id,
      number: 1n,
      origin: 'answer',
      status: 'complete',
      text: 'photosynthesis',
      created_at: 1n
    })
    .returning()
    .get();

  return { db, source, document, note, message, version };
}

function checkViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.cause instanceof Error &&
    'errno' in error.cause &&
    error.cause.errno === 275
  );
}

test('message instructions are nullable but otherwise nonblank and bounded', async ({
  databases,
  assert: assertions
}) => {
  const assert: DatabaseAssert = assertions;

  const { db, version } = await newDb(databases);

  assert.strictEqual(version.instruction, null);

  for (const instruction of ['', '   ', '\t\n\r', '\u00a0\u2003\ufeff', 'x'.repeat(100001)])
    assertThrowsMatching(
      { assert },
      () =>
        db
          .update(schema.message_versions)
          .set({ origin: 'instruction', instruction })
          .where(eq(schema.message_versions.id, version.id))
          .run(),
      checkViolation
    );

  db.update(schema.message_versions)
    .set({ origin: 'instruction', instruction: 'x'.repeat(100000) })
    .where(eq(schema.message_versions.id, version.id))
    .run();
  assert.strictEqual(db.select().from(schema.message_versions).get()?.instruction?.length, 100000);
});

test('message citations enforce unsigned 32 bit positive markers', async ({
  databases,
  assert: assertions
}) => {
  const assert: DatabaseAssert = assertions;

  const { db, version } = await newDb(databases);
  const citation = { source_name: 'N', anchor: '{}', quote: 'Quote' };

  for (const marker of [0n, -1n, 4294967296n]) {
    assertThrowsMatching(
      { assert },
      () =>
        db
          .insert(schema.citations)
          .values({ ...citation, version_id: version.id, marker })
          .run(),
      checkViolation
    );
  }

  for (const marker of [1n, 4294967295n]) {
    db.insert(schema.citations)
      .values({ ...citation, version_id: version.id, marker })
      .run();
  }

  assert.strictEqual(db.select().from(schema.citations).all().length, 2);
});

/** Undoes the shorts migrations, which are newer than the libraries these tests recreate. */
const dropShorts =
  'DROP TABLE short_discards; DROP TABLE short_videos; DROP TABLE shorts; DROP TABLE short_requests;';

test('retiring search indexes preserves messages, citations and snapshot compatibility', async ({
  onTestFinished,
  temporaryDirectory,
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const folder = await temporaryDirectory({ prefix: 'study-constraint-migration-' });
  const path = `${folder.path}/study.db`;

  onTestFinished(() => folder[Symbol.asyncDispose]());
  const first = await Db.open(path);
  const original = first.orm;

  const { message, version } = seed(original);

  original
    .update(schema.messages)
    .set({ active_version_id: version.id })
    .where(eq(schema.messages.id, message.id))
    .run();
  original
    .insert(schema.citations)
    .values({ version_id: version.id, marker: 1n, source_name: 'N', anchor: '{}', quote: 'Q' })
    .run();
  // Recreate a pre-upgrade library with a populated index and its old Drizzle receipts.
  first.exec(`
    DELETE FROM __drizzle_migrations WHERE name >= '20261213160814_retire_full_text_search';
    ${dropShorts}
    DROP INDEX message_versions_history_idx;
    CREATE UNIQUE INDEX message_versions_message_id_number_unique ON message_versions(message_id, number);
    UPDATE __drizzle_migrations
      SET hash='1913e639009ee87ebb01b8d6f492144e43f60529b02f13ce82a545c350e18917'
      WHERE name='20261205051416_workflow-listing';
    UPDATE __drizzle_migrations
      SET hash='0ead95f445df611101629715416c63b14c954b7aaf5e6d8aa8830abcc1df7e6d'
      WHERE name='20261210154432_consolidate_migration_receipts';
    CREATE VIRTUAL TABLE IF NOT EXISTS message_fts USING fts5(text, content='message_versions', content_rowid='id');
    CREATE TRIGGER IF NOT EXISTS message_fts_ai AFTER INSERT ON message_versions BEGIN
      INSERT INTO message_fts(rowid, text) VALUES (new.id, new.text);
    END;
    INSERT INTO message_fts(message_fts) VALUES('rebuild');
  `);
  first.close();

  const connection = await Db.open(path);

  onTestFinished(() => connection.close());
  const db = connection.orm;

  assert.strictEqual(db.select().from(schema.messages).get()?.active_version_id, version.id);
  assert.strictEqual(db.select().from(schema.citations).all().length, 1);
  expect(db.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  expect(
    db.all(sql`SELECT name FROM sqlite_schema WHERE name IN ('message_fts', 'message_fts_ai')`)
  ).toStrictEqual([]);
  expect(db.select().from(schema.message_versions).get()?.text).toBe('photosynthesis');
  expect(await Db.validateSnapshot(path)).toBe(connection.schemaIdentity());
});

test('retiring the library sync binding drops a stored binding and keeps the library', async ({
  onTestFinished,
  temporaryDirectory,
  expect
}) => {
  const folder = await temporaryDirectory({ prefix: 'study-constraint-migration-' });
  const path = `${folder.path}/study.db`;

  onTestFinished(() => folder[Symbol.asyncDispose]());
  const first = await Db.open(path);
  const { note } = seed(first.orm);

  // Recreate a library at the previous migration that holds a binding.
  first.exec(`
    DELETE FROM __drizzle_migrations WHERE name >= '20261220173331_retire_library_sync_binding';
    ${dropShorts}
    CREATE TABLE sync_binding (
      id integer PRIMARY KEY,
      provider text NOT NULL,
      url text NOT NULL,
      token text NOT NULL,
      database_name text NOT NULL,
      CONSTRAINT "sync_binding_singleton" CHECK(id = 1),
      CONSTRAINT "sync_binding_provider" CHECK(provider IN ('turso'))
    );
    INSERT INTO sync_binding VALUES (1, 'turso', 'turso://library.turso.io', 'token', 'library');
  `);
  first.close();

  const connection = await Db.open(path);

  onTestFinished(() => connection.close());
  const db = connection.orm;

  expect(db.all(sql`SELECT name FROM sqlite_schema WHERE name = 'sync_binding'`)).toStrictEqual([]);
  expect(db.select().from(schema.notes).get()?.id).toBe(note.id);
  expect(await Db.validateSnapshot(path)).toBe(connection.schemaIdentity());
});

for (const table of ['message_versions'] as const)
  for (const keepLowerRow of [false, true])
    test(`fresh baseline preserves deleted ${table} identities across reopen with ${keepLowerRow ? 'surviving rows' : 'an empty table'}`, async ({
      onTestFinished,
      temporaryDirectory,
      assert: assertions,
      expect
    }) => {
      const assert: DatabaseAssert = assertions;

      const folder = await temporaryDirectory({ prefix: 'study-migration-sequences-' });
      const path = `${folder.path}/study.db`;

      onTestFinished(() => folder[Symbol.asyncDispose]());
      const first = await Db.open(path);
      const original = first.orm;

      const { message } = seed(original);
      const target = schema.message_versions;

      original.delete(schema.message_versions).run();
      const highest = (1n << 62n) + 1n;
      const insert = (db: Db['orm'], ordinal: bigint, id?: bigint) => {
        return db
          .insert(schema.message_versions)
          .values({
            id: id === undefined ? undefined : versionIdSchema.parse(id),
            message_id: message.id,
            number: ordinal + 1n,
            origin: 'answer',
            status: 'complete',
            text: 'Answer',
            created_at: 1n
          })
          .returning()
          .get().id;
      };
      const lower = insert(original, 0n);

      assert.strictEqual(insert(original, 1n, highest), highest);
      original
        .delete(target)
        .where(sql`${target.id} = ${highest}`)
        .run();

      if (!keepLowerRow)
        original
          .delete(target)
          .where(sql`${target.id} = ${lower}`)
          .run();

      first.close();
      const connection = await Db.open(path);

      onTestFinished(() => connection.close());
      assert.strictEqual(
        connection.orm.get(sql`SELECT seq FROM sqlite_sequence WHERE name = ${table}`)?.seq,
        highest
      );
      expect(insert(connection.orm, 2n)).toBeGreaterThan(highest);
      expect(connection.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
    });
