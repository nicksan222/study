import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { SqliteStrategy } from './bun/strategies/sqlite/sqlite.strategy.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DATABASE_STRATEGIES, DatabaseService } from './database.service.ts';
import type { ChangeHint } from './database.types.ts';
import { projects } from './schema.ts';
import type { DatabaseStrategy } from './strategies/database.strategy.ts';

test('advances revisions and publishes hints only for committed changes', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const observed: ChangeHint[] = [];
    const before = await database.revisions();

    module.get(ChangeFeedService).subscribe((change) => observed.push(change));

    await expect(
      database.transaction(['projects'], async (tx) => {
        await tx
          .insert(projects)
          .values({ name: 'Rolled back', created_at: 1n, updated_at: 1n })
          .run();

        throw new Error('Rollback');
      })
    ).rejects.toThrow('Rollback');
    expect(await database.revisions()).toEqual(before);
    expect(observed).toEqual([]);

    await database.transaction(['projects'], (tx) =>
      tx.insert(projects).values({ name: 'Kept', created_at: 1n, updated_at: 1n }).run()
    );

    expect((await database.revisions()).scopes.projects).toBe((before.scopes.projects ?? 0n) + 1n);
    expect(observed).toEqual([['projects']]);
  } finally {
    await module.close();
  }
});

test('the library closes on shutdown', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();

  await module.init();
  const database = module.get(DatabaseService);

  expect(await database.read((tx) => tx.select().from(projects).all())).toEqual([]);
  await module.close();

  await expect(database.read(() => true)).rejects.toThrow('unavailable');
});

test('a library that fails after opening is closed and its lease released', async () => {
  let closed = false;

  /** A local library whose every transaction fails. */
  const broken: DatabaseStrategy = {
    serves: async () => true,
    async open(path) {
      const handle = await new SqliteStrategy().open(path);

      return {
        ...handle,
        orm: Object.assign(Object.create(handle.orm) as typeof handle.orm, {
          transaction: () => Promise.reject(new Error('Broken'))
        }),
        close: async () => {
          await handle.close();
          closed = true;
        }
      };
    }
  };

  const options = DatabaseTestingModule.forRoot();
  const failing = await Test.createTestingModule({ imports: [options] })
    .overrideProvider(DATABASE_STRATEGIES)
    .useValue([broken])
    .compile();

  await expect(failing.init()).rejects.toThrow('Broken');
  expect(closed).toBe(true);

  const next = await Test.createTestingModule({ imports: [options] }).compile();

  try {
    await next.init();
    expect(await next.get(DatabaseService).read(() => true)).toBe(true);
  } finally {
    await next.close();
  }
});
