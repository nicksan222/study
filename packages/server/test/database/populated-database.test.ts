import { sql } from 'drizzle-orm';

import { Db } from '#core/database/db';

import { test } from './database.fixture.ts';
import { populateDatabase, unpopulatedTables } from './fixtures/populated-database.ts';
import { schemaTableNames } from './fixtures/population.ts';

test('the application journey leaves rows in every table of the schema', async ({
  databases,
  expect
}) => {
  const path = `${(await databases()).dir}/populated.db`;

  await populateDatabase(path);

  const db = await Db.openSnapshot(path);

  try {
    const empty = schemaTableNames()
      .filter(
        (name) => db.orm.get(sql`SELECT 1 FROM ${sql.identifier(name)} LIMIT 1`) === undefined
      )
      .toSorted();

    // A new table fails here until a population step writes it through its service.
    expect(empty).toEqual([...unpopulatedTables]);
  } finally {
    db.close();
  }
}, 120_000);
