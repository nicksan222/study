import { getTableName } from 'drizzle-orm';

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
