import { getTableName } from 'drizzle-orm';

import { registeredSeeders } from '#core/database';
import { source_extraction_revisions } from '#schema';

import { test } from './database.fixture.ts';
import { seedDatabase, tableSeeders, uncoveredForeignKeys } from './fixtures/seeding.ts';

const seeders = tableSeeders();

test('every table declares a seeder whose references cover its foreign keys', ({ expect }) => {
  const missing = [...seeders].flatMap(([table, seeder]) => (seeder ? [] : [getTableName(table)]));

  expect(missing).toStrictEqual([]);
  expect(
    [...seeders.values()].flatMap((seeder) => (seeder ? uncoveredForeignKeys(seeder) : []))
  ).toStrictEqual([]);
});

test('seeding the database stores a row in every table', async ({ databases, expect }) => {
  await using database = await databases();

  expect(Object.fromEntries(await seedDatabase(await database.open()))).toStrictEqual({});
});

// Seeders run in the order their modules were imported, which the importer decides.
test('seeding stores a row in every table when a retained extraction is seeded first', async ({
  databases,
  expect
}) => {
  await using database = await databases();
  const retaining = registeredSeeders().filter(
    (seeder) => seeder.table === source_extraction_revisions
  );
  const order = [
    ...retaining,
    ...registeredSeeders().filter((seeder) => !retaining.includes(seeder))
  ];

  expect(Object.fromEntries(await seedDatabase(await database.open(), order))).toStrictEqual({});
});
