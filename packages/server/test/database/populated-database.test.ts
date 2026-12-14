import { createTestApp } from '../testing/create-test-app.ts';
import { test } from './database.fixture.ts';
import { seedSnapshot } from './fixtures/seed-schema.ts';

test('startup serves a project from a snapshot seeded across every table', async ({
  database,
  expect
}) => {
  await seedSnapshot(database.path);
  await using app = await createTestApp({ databasePath: database.path });

  const { items } = await app.client.projects.list({ limit: 1 });

  expect(items).toHaveLength(1);
});
