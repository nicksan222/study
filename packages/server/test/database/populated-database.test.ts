import { Db } from '#core/database/db';

import { test } from './database.fixture.ts';
import {
  populateDatabase,
  populatedDatabase,
  unpopulatedTables
} from './fixtures/populated-database.ts';
import { emptyTables, schemaTableNames } from './fixtures/population.ts';

test('the application journey leaves rows in every table of the schema', async ({
  databases,
  expect
}) => {
  const path = `${(await databases()).dir}/populated.db`;

  await populateDatabase(path);

  const db = await Db.openSnapshot(path);

  try {
    const tables = schemaTableNames();
    const empty = emptyTables(db, tables);

    // A new table fails here until a population step writes it through its service.
    expect(empty).toEqual([...unpopulatedTables]);

    // A later revision carries this file through its migrations.
    await db.snapshot(populatedDatabase.path);
    await Bun.write(
      populatedDatabase.tables,
      JSON.stringify(tables.filter((name) => !empty.includes(name)))
    );
  } finally {
    db.close();
  }
}, 120_000);
