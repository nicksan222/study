import { sql } from 'drizzle-orm';

import { Db } from '#core/database/bun';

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

test('the content of a library is its shorts, not the videos drawn from them', async ({
  createTestDatabase,
  onTestFinished,
  expect
}) => {
  const location = await createTestDatabase();

  onTestFinished(() => location.cleanup());
  const db = await location.open();
  const empty = db.contentIdentity();

  db.exec(`INSERT INTO short_requests(id,topic,inputs,style,event_id,created_at)
    VALUES('request','Cells','[]','bold','request',0)`);
  db.exec(`INSERT INTO shorts(id,request_id,title,style,language,part,parts,position,pages,pictures,event_id,created_at)
    VALUES(1,'request','Cells','bold','english',1,1,0,'[]','[]','draw',0)`);
  const written = db.contentIdentity();

  expect(written).not.toBe(empty);
  db.exec(`INSERT INTO short_videos(short_id,event_id,style,duration_ms,voiced,poster,video)
    VALUES(1,'draw','bold',1000,0,x'01',x'01')`);
  expect(db.contentIdentity()).toBe(written);
});
