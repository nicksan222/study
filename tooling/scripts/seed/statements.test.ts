import { Db } from '@study/server/testing/seed';
import { projects } from '@study/server/testing/seed';
import { test } from '@study/tooling/testing/unit';

import { demoProjects } from './fixtures/index.ts';
import { seedScenario } from './harnesses/scenario.ts';
import { recordStatements } from './statements.ts';

/** Every row of every table, without the times at which this copy was migrated. */
function content(db: Db): Record<string, unknown[]> {
  const tables = db.sqlite
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name <> '__drizzle_migrations'"
    )
    .all();

  return Object.fromEntries(
    tables.map(({ name }) => [name, db.sqlite.query(`SELECT * FROM "${name}"`).all()])
  );
}

/** What `statements` leave in a new library. */
async function replayed(statements: readonly string[]): Promise<Record<string, unknown[]>> {
  const db = await Db.open(':memory:');

  try {
    for (const statement of statements) db.exec(statement);

    return content(db);
  } finally {
    db.close();
  }
}

test('the recorded statements only write rows and leave exactly what the seed wrote', async ({
  expect
}) => {
  let seeded: Record<string, unknown[]> = {};

  const statements = await recordStatements((db) => {
    seedScenario(db, demoProjects);
    seeded = content(db);
  });

  expect(seeded.projects).toHaveLength(demoProjects.length);
  expect(statements.filter((statement) => !/^(insert into|update) "/.test(statement))).toEqual([]);
  expect(await replayed(statements)).toEqual(seeded);
});

test('text that looks like SQL is recorded as text', async ({ expect }) => {
  const name = `'); DROP TABLE projects; -- ? "è" \n $1`;

  const statements = await recordStatements((db) => {
    db.orm.insert(projects).values({ name, created_at: 1n, updated_at: 1n }).run();
  });

  expect((await replayed(statements)).projects).toEqual([expect.objectContaining({ name })]);
});

test('refuses a seed that does more than write rows', async ({ expect }) => {
  await expect(recordStatements((db) => void db.orm.delete(projects).run())).rejects.toThrow(
    'The seed may only write rows'
  );
});
