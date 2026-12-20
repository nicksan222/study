import { sql } from 'drizzle-orm';

import { lostRows, verifyUpgrade, withDatabase } from './database-upgrade.ts';
import { test } from './database.fixture.ts';
import { seedSnapshot } from './fixtures/seeding.ts';

test('startup preserves every seeded table and serves the project through the API', async ({
  database,
  expect
}) => {
  const snapshot = `${database.dir}/seeded.db`;

  await seedSnapshot(snapshot);

  expect(await verifyUpgrade(snapshot, database.path)).toHaveLength(1);
});

test('the upgrade check reports a seeded row that is gone or changed', async ({
  database,
  expect
}) => {
  const snapshot = `${database.dir}/seeded.db`;

  await seedSnapshot(snapshot);
  await Bun.write(database.path, Bun.file(snapshot));

  const lost = await withDatabase(database.path, (db) => {
    db.orm.run(sql`UPDATE projects SET name = 'Renamed' WHERE id = (SELECT min(id) FROM projects)`);
    db.orm.run(
      sql`DELETE FROM workflow_receipts WHERE rowid = (SELECT min(rowid) FROM workflow_receipts)`
    );
    db.orm.run(sql`DROP TABLE ai_usage`);

    return lostRows(db, snapshot);
  });

  expect(lost).toStrictEqual([
    expect.stringMatching(/^ai_usage: table dropped with [1-9]\d* row\(s\)$/),
    'projects: 1 row(s) missing or changed',
    'workflow_receipts: 1 row(s) missing or changed'
  ]);
});
