import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from './files.ts';
import { projects } from './schema.ts';
import { Turso } from './turso.ts';

const turso = new Turso();

test('an explicit import reserves the next identity within a Turso transaction', async () => {
  const replica = await turso.open(':memory:');

  try {
    await replica.orm.transaction(async (tx) => {
      const values = { name: 'Project', created_at: 1n, updated_at: 1n };
      const initial = (await tx.insert(projects).values(values).returning().get())!;
      const importedId = (initial.id + (60_000n << 22n)) as typeof initial.id;

      await tx.insert(projects).values({ ...values, id: importedId });
      const next = await tx.insert(projects).values(values).returning().get();

      expect(next?.id).toBeGreaterThan(importedId);
    });
  } finally {
    await replica.close();
  }
});

test('offline writes retain their 64-bit IDs after reopening without credentials', async () => {
  await using dir = await temporaryDirectory('study-turso-');
  const path = dir.path + '/library.db';
  const first = await turso.open(path);
  const row = await first.orm
    .insert(projects)
    .values({ name: 'Offline', created_at: 1n, updated_at: 1n })
    .returning()
    .get()
    .finally(first.close);

  const next = await turso.open(path);

  try {
    expect(row?.id).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
    expect(await next.orm.select().from(projects).get()).toEqual(row);
  } finally {
    await next.close();
  }
});
