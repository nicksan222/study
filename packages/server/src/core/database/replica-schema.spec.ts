import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { Db } from './db.ts';
import { temporaryDirectory } from './files.ts';
import { Turso } from './turso.ts';

const turso = new Turso();

test('a replica with a substituted trigger cannot open for writes', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/replaced.db';
  const first = await turso.open(path);

  try {
    await first.orm.run(sql`DROP TRIGGER authored_source_blocks_delete`);
    await first.orm.run(
      sql`CREATE TRIGGER authored_source_blocks_delete AFTER INSERT ON projects BEGIN SELECT 1; END`
    );
  } finally {
    await first.close();
  }

  await expect(turso.open(path)).rejects.toThrow('Incomplete library triggers');
});

test('migration receipts cannot hide a missing uniqueness constraint', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/missing-index.db';
  const replica = await turso.open(path);

  try {
    await replica.orm.run(sql`DROP INDEX blocks_document_id_ordinal_unique`);
  } finally {
    await replica.close();
  }

  await expect(turso.open(path)).rejects.toThrow(
    'Invalid library schema for blocks_document_id_ordinal_unique'
  );
});

test('a replica can restore a completely missing trigger set from the bundled schema', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/bootstrap.db';
  const replica = await turso.open(path);
  const triggers = sql`SELECT name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name`;
  const expected = await replica.orm.all<{ name: string; sql: string }>(triggers);

  try {
    await replica.orm.transaction(async (tx) => {
      for (const { name } of expected) await tx.run(sql`DROP TRIGGER ${sql.identifier(name)}`);
    });
    expect(await replica.orm.all(triggers)).toEqual([]);
  } finally {
    await replica.close();
  }

  const restored = await turso.open(path);

  try {
    expect(await restored.orm.all(triggers)).toEqual(expected);
  } finally {
    await restored.close();
  }
});

test('a peer cannot add a uniqueness constraint that rejects valid local edits', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/unexpected-index.db';
  const replica = await turso.open(path);

  try {
    await replica.orm.run(sql`CREATE UNIQUE INDEX one_name ON projects(name)`);
  } finally {
    await replica.close();
  }

  await expect(turso.open(path)).rejects.toThrow('Unexpected library schema');
});

test('fresh replicas match upgraded quiz columns and never publish a temporary table', async ({
  onTestFinished
}) => {
  const db = await Db.open(':memory:');

  onTestFinished(() => db.close());
  const fresh = await turso.open(':memory:');

  onTestFinished(() => fresh.close());
  const columns = sql`PRAGMA table_info(material_quiz_responses)`;
  const objects = sql`SELECT name FROM sqlite_schema WHERE tbl_name='material_quiz_responses' AND sql IS NOT NULL ORDER BY name`;

  const replicaColumns = await fresh.orm.all<{ type: string }>(columns);

  expect(replicaColumns.map((row) => ({ ...row, type: row.type.toUpperCase() }))).toEqual(
    db.orm.all(columns)
  );
  expect(await fresh.orm.all(objects)).toEqual(db.orm.all(objects));
  const created = await fresh.orm.all<{ after: Uint8Array }>(
    sql`SELECT after FROM turso_cdc WHERE table_name='sqlite_schema' AND after IS NOT NULL`
  );
  const decoder = new TextDecoder();
  const ddl = created.map((row) => decoder.decode(row.after)).join('\n');

  expect(ddl).toContain('CREATE TABLE "material_quiz_responses"');
  expect(ddl).not.toContain('__new_material_quiz_responses');
});

test('a populated replica remains readable after the quiz table rebuild and another restart', async () => {
  await using dir = await temporaryDirectory('study-upgrade-');
  const path = dir.path + '/quiz.db';
  const original = await turso.open(path);

  try {
    await original.orm.run(
      sql`INSERT INTO projects(id, name, created_at, updated_at) VALUES (47, 'Retained', 1, 1)`
    );
    // Reapply the physical table swap, which Turso skips on fresh installs.
    await original.orm.run(
      sql`DELETE FROM __drizzle_migrations WHERE name='20261213165455_validate_matching_answers'`
    );
  } finally {
    await original.close();
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    const upgraded = await turso.open(path);

    try {
      expect(upgraded.sync).toBeUndefined();
      expect(await upgraded.orm.get(sql`SELECT name FROM projects WHERE id=47`)).toEqual({
        name: 'Retained'
      });
    } finally {
      await upgraded.close();
    }
  }
});
