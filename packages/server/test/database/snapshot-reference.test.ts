import { sql } from 'drizzle-orm';

import { Db } from '../../src/core/database/db.ts';
import { test } from './database.fixture.ts';
import type { DatabaseAssert } from './database.fixture.ts';

test('snapshot identity is stable across SQL source line endings', async ({
  createTestDatabase,
  onTestFinished,
  expect
}) => {
  const location = await createTestDatabase();

  onTestFinished(() => location.cleanup());
  const db = await location.open();
  const identity = db.schemaIdentity();

  const trigger = db.orm.get<{ sql: string }>(
    sql`SELECT sql FROM sqlite_schema WHERE name='document_asset_insert'`
  )!;

  db.exec('DROP TRIGGER document_asset_insert');
  db.exec(trigger.sql.replaceAll('\n', '\r\n'));

  expect(await Db.validateSnapshot(location.path)).toBe(identity);
});

test.for([
  "UPDATE __drizzle_migrations SET hash='tampered'",
  "UPDATE __drizzle_migrations SET name='renamed'",
  "INSERT INTO __drizzle_migrations(name,hash,created_at) VALUES('20991231000000_future','extra',0)"
])(
  'snapshot validation rejects an altered migration history (%s)',
  async (change, { onTestFinished, createTestDatabase, assert: assertions, expect }) => {
    const assert: DatabaseAssert = assertions;

    const location = await createTestDatabase();

    onTestFinished(() => location.cleanup());
    const db = await location.open();
    const target = `${location.dir}/snapshot.sqlite`;

    await db.snapshot(target);

    assert.strictEqual(await Db.validateSnapshot(target), db.schemaIdentity());

    const candidate = await Db.openSnapshot(target);

    try {
      candidate.exec(change);
    } finally {
      candidate.close();
    }

    await expect(Db.validateSnapshot(target)).rejects.toThrow(/Unsupported snapshot schema/);
    assert.strictEqual(await Db.validateSnapshot(location.path), db.schemaIdentity());
  }
);
