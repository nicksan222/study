import { projects } from '../../src/core/database/schema.ts';
import { test } from './database.fixture.ts';

test('independent libraries can merge project inserts while preserving their original IDs', async ({
  db,
  databases,
  expect
}) => {
  const other = await (await databases()).open();
  const project = (name: string) => ({ name, created_at: 1n, updated_at: 1n });
  const first = db.orm
    .insert(projects)
    .values([project('A'), project('B')])
    .returning()
    .all();
  const second = other.orm.insert(projects).values(project('C')).returning().get();

  db.orm.insert(projects).values(second).run();
  expect(db.orm.select().from(projects).orderBy(projects.id).all()).toEqual(
    expect.arrayContaining([...first, second])
  );
  expect(first[0]!.id).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
});

test('explicit identity imports immediately advance the live connection clock', ({
  db,
  expect
}) => {
  const values = { name: 'Project', created_at: 1n, updated_at: 1n };
  const initial = db.orm.insert(projects).values(values).returning().get();
  const importedId = (initial.id + (60_000n << 22n)) as typeof initial.id;

  db.orm
    .insert(projects)
    .values({ ...values, id: importedId })
    .run();
  const next = db.orm.insert(projects).values(values).returning().get();

  expect(next.id).toBeGreaterThan(importedId);
});

test('mixed imports reserve explicit IDs without observing other integer values', ({
  db,
  expect
}) => {
  const values = { name: 'Project', created_at: (1n << 63n) - 1n, updated_at: (1n << 63n) - 1n };
  const initial = db.orm.insert(projects).values(values).returning().get();
  const importedId = (initial.id + (60_000n << 22n)) as typeof initial.id;
  const [generated, imported] = db.orm
    .insert(projects)
    .values([values, { ...values, id: importedId }])
    .returning()
    .all();

  expect(generated?.id).toBeGreaterThan(importedId);
  expect(imported?.id).toBe(importedId);
});
