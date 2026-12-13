import { expect, test } from 'vite-plus/test';

import { Db } from './db.ts';
import { temporaryDirectory } from './files.ts';
import { sql } from './index.ts';
import { LiveDatabase } from './live-database.ts';
import { exportSnapshot } from './live-snapshot.ts';
import { preferences, projects } from './schema.ts';
import { Turso } from './turso.ts';

const driver = new Turso();

test('a portable snapshot preserves bigint IDs and excludes replica metadata', async () => {
  await using directory = await temporaryDirectory('study-replica-export-');
  const db = await LiveDatabase.open(directory.path + '/library.db', driver);
  const path = directory.path + '/backup.db';

  try {
    const project = await db.transaction((tx) =>
      tx.orm
        .insert(projects)
        .values({ name: 'Offline', created_at: 1n, updated_at: 1n })
        .returning()
        .get()
    );

    await db.transaction((tx) =>
      tx.orm.insert(preferences).values({ scope: 'private.sync', key: 'conflict', value: 'true' })
    );

    await exportSnapshot(db, path, 64 * 1024 * 1024);
    const snapshot = await Db.openSnapshot(path);

    try {
      expect(snapshot.orm.select().from(preferences).all()).toEqual([]);
      expect(snapshot.orm.select().from(projects).get()).toEqual(project);
      expect(
        snapshot.orm.get(sql`SELECT name FROM sqlite_schema WHERE name='turso_cdc'`)
      ).toBeUndefined();
    } finally {
      snapshot.close();
    }
  } finally {
    await db.close();
  }
});
