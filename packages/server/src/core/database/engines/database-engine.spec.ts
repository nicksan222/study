import { sql } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { temporaryDirectory } from '../files.ts';
import { projects } from '../schema.ts';
import type { DatabaseEngine } from './database-engine.ts';
import { LocalEngine } from './local.engine.ts';
import { TursoEngine } from './turso.engine.ts';

const local = new LocalEngine();

const engines: [string, DatabaseEngine][] = [
  ['local', local],
  ['turso', new TursoEngine(local)]
];

test.for(engines)('the %s engine serves the library the same way', async ([, engine]) => {
  await using dir = await temporaryDirectory('study-engine-');
  const library = await engine.open(dir.path + '/library.db');

  try {
    const row = await library.orm.transaction(async (tx) =>
      tx.insert(projects).values({ name: 'Kept', created_at: 1n, updated_at: 1n }).returning().get()
    );

    await expect(
      library.orm.transaction(async (tx) => {
        await tx.insert(projects).values({ name: 'Undone', created_at: 2n, updated_at: 2n }).run();

        throw new Error('Undo');
      })
    ).rejects.toThrow('Undo');

    expect(row?.id).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
    expect(await library.orm.select().from(projects).get()).toEqual(row);
    expect(await library.orm.select().from(projects).all()).toEqual([row]);
    expect(await library.orm.all(sql`SELECT name FROM projects`)).toEqual([{ name: 'Kept' }]);
    expect(await library.orm.get(sql`SELECT name FROM projects`)).toEqual({ name: 'Kept' });
    expect(await library.orm.get(sql`SELECT name FROM projects WHERE name = ${'None'}`)).toBe(
      undefined
    );
    expect(
      await library.orm.get(sql`SELECT x'0102' AS bytes, ${true} AS flag, ${2n ** 60n} AS big`)
    ).toEqual({ bytes: new Uint8Array([1, 2]), flag: 1n, big: 2n ** 60n });
    expect(await library.sync()).toEqual({ pulled: false });
  } finally {
    await library.close();
  }
});
