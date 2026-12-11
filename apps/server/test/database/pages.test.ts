import { sql } from 'drizzle-orm';

import type { Db } from '../../src/core/database/db.ts';
import { test } from './database.fixture.ts';
import type { DatabaseAssert } from './database.fixture.ts';

type Databases = () => Promise<{ open(): Promise<Db> }>;

async function fixture(databases: Databases) {
  const location = await databases();
  const db = await location.open();

  db.exec(`INSERT INTO content_snapshots(id,extractor_version,meta,created_at)
    VALUES (1,0,'{}',1),(2,0,'{}',1),(3,0,'{}',1);
    INSERT INTO blocks(document_id,ordinal,kind,editing_id,content,text,anchor)
    SELECT id,0,'paragraph','block-'||id,
      '{"type":"paragraph","inlines":[{"type":"text","text":"Authored","marks":[]}]}',
      'Authored','{"type":"authored"}' FROM content_snapshots;
    INSERT INTO pages(id,title,created_at,updated_at)
    VALUES (1,'First',1,1),(2,'Second',1,1);
    INSERT INTO page_versions(id,page_id,number,content_snapshot_id,created_at)
    VALUES (1,1,1,1,1),(2,1,2,2,1),(3,2,1,3,1);`);

  return db;
}

test('authored documents have independent identity and survive all note links being removed', async ({
  databases,
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await fixture(databases);

  db.exec(`INSERT INTO notes(id,title,title_source,created_at,updated_at)
    VALUES (1,'One','user',1,1),(2,'Two','user',1,1);
    INSERT INTO note_pages(note_id,page_id,position) VALUES (1,1,0),(1,2,1),(2,1,0);
    DELETE FROM notes;`);
  assert.strictEqual(db.orm.get(sql`SELECT count(*) AS n FROM pages`)?.n, 2n);
  assert.strictEqual(db.orm.get(sql`SELECT count(*) AS n FROM page_versions`)?.n, 3n);
  assert.strictEqual(db.orm.get(sql`SELECT count(*) AS n FROM note_pages`)?.n, 0n);
  expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
});

test('authored ancestry and edit receipts cannot refer to another document', async ({
  databases,
  assert: assertions
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await fixture(databases);

  db.exec(`UPDATE page_versions SET status='published',published_at=2 WHERE id IN (1,3);
    INSERT INTO page_version_parents(version_id,parent_version_id,page_id)
    VALUES (2,1,1);`);
  assert.throws(() =>
    db.exec(`INSERT INTO page_version_parents
    (version_id,parent_version_id,page_id) VALUES (2,3,1)`)
  );
  db.exec(`UPDATE page_versions SET status='published',published_at=3 WHERE id=2`);
  assert.throws(() =>
    db.exec(`INSERT INTO page_edit_receipts
    (page_id,key,operation,intent,expected_version_id,current_version_id,submitted_version_id,outcome)
    VALUES (1,'forged','save','{}',1,1,3,'saved')`)
  );
  db.exec(`INSERT INTO page_edit_receipts
    (page_id,key,operation,intent,expected_version_id,current_version_id,submitted_version_id,outcome)
    VALUES (1,'save','save','{}',1,1,2,'saved');`);
  assert.throws(() => db.exec(`UPDATE page_edit_receipts SET intent='{"changed":true}'`));
});

test('publication seals authored versions, ancestry and canonical blocks at SQLite level', async ({
  databases,
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await fixture(databases);

  db.exec(`UPDATE page_versions SET status='published',published_at=2 WHERE id=1;
    INSERT INTO page_version_parents(version_id,parent_version_id,page_id)
    VALUES (2,1,1);
    UPDATE page_versions SET status='published',published_at=3 WHERE id=2;`);
  assert.throws(() => db.exec(`UPDATE page_versions SET creator='agent' WHERE id=1`));
  assert.throws(() => db.exec(`DELETE FROM page_versions WHERE id=1`));
  assert.throws(() => db.exec(`UPDATE content_snapshots SET meta='{"changed":true}' WHERE id=1`));
  assert.throws(() => db.exec(`UPDATE blocks SET text='Changed' WHERE document_id=1`));
  assert.throws(() => db.exec(`DELETE FROM blocks WHERE document_id=1`));
  assert.throws(() => db.exec(`DELETE FROM page_version_parents WHERE version_id=2`));
  assert.throws(() =>
    db.exec(`INSERT INTO page_version_parents
    (version_id,parent_version_id,page_id) VALUES (1,2,1)`)
  );
  expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
});

test('deleted Pages permit only metadata removal and cannot regain annotation content', async ({
  databases,
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await fixture(databases);

  db.exec(`UPDATE page_versions SET instruction='PRIVATE_INSTRUCTION',language='english' WHERE id=1;
    UPDATE page_versions SET status='published',published_at=2 WHERE id=1;
    INSERT INTO page_annotations(id,page_id,revision) VALUES(1,1,1);
    INSERT INTO page_annotation_revisions(annotation_id,revision,page_id,version_id,snapshot_id,payload)
    VALUES(1,1,1,1,1,'{"id":"1","revision":"1","target":{"pageId":"1","range":{"versionId":"1","snapshotId":"1","blockId":"block-1","start":0,"end":1}},"kind":"note","note":"PRIVATE_ANNOTATION","deleted":false,"operation":"create"}');`);
  const annotation = db.orm.get<{ payload: string }>(
    sql`SELECT payload FROM page_annotation_revisions`
  )!;

  assert.throws(() => db.exec('DELETE FROM page_annotation_revisions'));
  assert.throws(() =>
    db.exec('UPDATE page_versions SET instruction=NULL,language=NULL WHERE id=1')
  );
  db.exec("INSERT INTO page_retirements(version_id,reason,created_at) VALUES(1,'history',3)");
  assert.throws(() => db.exec('DELETE FROM page_annotation_revisions'));
  db.exec(`INSERT INTO page_deletions(page_id,created_at) VALUES(1,4);
    UPDATE page_versions SET instruction=NULL,language=NULL WHERE id=1;
    DELETE FROM page_annotation_revisions;`);
  assert.strictEqual(
    db.orm.get(sql`SELECT instruction FROM page_versions WHERE id=1`)?.instruction,
    null
  );
  assert.throws(() => db.exec("UPDATE page_versions SET instruction='RESURRECTED' WHERE id=1"));
  assert.throws(() => db.exec("UPDATE page_versions SET creator='agent' WHERE id=1"));
  assert.throws(() =>
    db.orm.run(
      sql`INSERT INTO page_annotation_revisions(annotation_id,revision,page_id,version_id,snapshot_id,payload) VALUES(1,1,1,1,1,${annotation.payload})`
    )
  );
  assert.throws(() => db.exec('DELETE FROM page_annotations'));
  expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
});

test('publication cannot use empty, source-owned or already-owned snapshots', async ({
  databases,
  assert: assertions
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await fixture(databases);

  db.exec(`INSERT INTO content_snapshots(id,extractor_version,meta,created_at) VALUES (4,0,'{}',1);
    INSERT INTO page_versions(id,page_id,number,content_snapshot_id,created_at)
    VALUES (4,1,3,4,1);`);
  assert.throws(() =>
    db.exec(`UPDATE page_versions SET status='published',published_at=2 WHERE id=4`)
  );
  db.exec(`INSERT INTO sources(id,origin,kind,mime,name,size_bytes,sha256,created_at)
    VALUES (7,'attachment','text','text/plain','Source',1,zeroblob(32),1);
    INSERT INTO content_snapshots(id,source_id,extractor_version,meta,created_at)
    VALUES (5,7,0,'{}',1);`);
  assert.throws(() =>
    db.exec(`INSERT INTO page_versions
    (page_id,number,content_snapshot_id,created_at) VALUES (1,4,5,1)`)
  );
  assert.throws(() =>
    db.exec(`INSERT INTO page_versions
    (page_id,number,content_snapshot_id,created_at) VALUES (2,2,1,1)`)
  );
});

test('authored publication rejects an exact input draft or retired dependent body', async ({
  databases,
  assert: assertions,
  expect
}) => {
  const assert: DatabaseAssert = assertions;

  const db = await fixture(databases);

  db.exec(`INSERT INTO page_inputs(version_id,position,page_version_id) VALUES(1,0,3);`);
  assert.throws(() =>
    db.exec(`UPDATE page_versions SET status='published',published_at=2 WHERE id=1`)
  );
  db.exec(
    `UPDATE page_versions SET status='published',published_at=2 WHERE id=3; UPDATE page_versions SET status='published',published_at=2 WHERE id=1;`
  );
  assert.throws(() =>
    db.exec(`INSERT INTO page_retirements(version_id,reason,created_at) VALUES(3,'history',3)`)
  );
  expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
});
