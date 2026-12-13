import { z } from 'zod';

import { Db } from '#core/database/db';

import { createTestApp } from '../testing/create-test-app.ts';
import { test } from './database.fixture.ts';
import { baseDatabase, populateDatabase } from './fixtures/populated-database.ts';
import { emptyTables, libraryContent, schemaTableNames } from './fixtures/population.ts';

const base = Bun.file(baseDatabase.path);

// `bun run database-upgrade <base-ref>` places the base revision's database before this runs.
test.skipIf(!(await base.exists()))(
  'the migrations carry a database populated at the base schema',
  async ({ databases, expect }) => {
    const path = `${(await databases()).dir}/upgraded.db`;
    const { tables, content } = z
      .object({ tables: z.array(z.string()), content: z.record(z.string(), z.unknown()) })
      .parse(await Bun.file(baseDatabase.tables).json());

    await Bun.write(path, base);
    await (await createTestApp({ databasePath: path })).close();

    // The migrated file must equal a fresh database's schema and hold no broken reference.
    const db = await Db.openSnapshot(path);

    try {
      const surviving = tables.filter((name) => schemaTableNames().includes(name));

      expect(emptyTables(db, surviving)).toEqual([]);
      expect(libraryContent(db)).toStrictEqual(content);
    } finally {
      db.close();
    }

    // Every service still completes its journey on top of the carried data.
    await populateDatabase(path);
    await Db.validateSnapshot(path);
  },
  120_000
);
