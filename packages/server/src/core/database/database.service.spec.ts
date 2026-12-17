import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { allDependencies } from '../../api/protocol.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DATABASE_STRATEGIES, DatabaseService } from './database.service.ts';
import type { ChangeHint } from './database.types.ts';
import { projects } from './schema.ts';
import type { DatabaseStrategy } from './strategies/database.strategy.ts';
import { sqliteStrategy } from './strategies/sqlite/sqlite.strategy.ts';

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
        await tx.orm
          .insert(projects)
          .values({ name: 'Rolled back', created_at: 1n, updated_at: 1n })
          .run();

        throw new Error('Rollback');
      })
    ).rejects.toThrow('Rollback');
    expect(await database.revisions()).toEqual(before);
    expect(observed).toEqual([]);

    await database.transaction(['projects'], (tx) =>
      tx.orm.insert(projects).values({ name: 'Kept', created_at: 1n, updated_at: 1n }).run()
    );

    expect((await database.revisions()).scopes.projects).toBe((before.scopes.projects ?? 0n) + 1n);
    expect(observed).toEqual([['projects']]);
  } finally {
    await module.close();
  }
});

test('rolled-back savepoints do not advance outer revision counters', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const before = await database.revisions();

    await database.transaction(['projects'], async (tx) => {
      await expect(
        tx.transaction(['projects'], async (nested) => {
          await nested.orm
            .insert(projects)
            .values({ name: 'Discarded', created_at: 1n, updated_at: 1n });

          throw new Error('Cancel');
        })
      ).rejects.toThrow('Cancel');

      expect(await tx.orm.select().from(projects)).toEqual([]);
    });

    expect(await database.revisions()).toEqual(before);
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

  expect(await database.read((tx) => tx.orm.select().from(projects).all())).toEqual([]);
  await module.close();

  await expect(database.read(() => true)).rejects.toThrow('unavailable');
});

test('rows the strategy brought in make every cached read stale', async () => {
  let changed = () => {};

  /** A local library that hands over the strategy's signal for rows changed from elsewhere. */
  const fed: DatabaseStrategy = {
    serves: async () => true,
    open(path, signal) {
      changed = signal;

      return sqliteStrategy.open(path, signal);
    }
  };

  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  })
    .overrideProvider(DATABASE_STRATEGIES)
    .useValue([fed])
    .compile();
  const observed: ChangeHint[] = [];

  module.get(ChangeFeedService).subscribe((change) => observed.push(change));
  await module.init();

  try {
    expect(observed).toEqual([]);
    changed();
    expect(observed).toEqual([allDependencies]);
  } finally {
    await module.close();
  }
});

test('a library that fails after opening is closed and its lease released', async () => {
  let closed = false;

  /** A local library whose every transaction fails. */
  const broken: DatabaseStrategy = {
    serves: async () => true,
    async open(path, signal) {
      const handle = await sqliteStrategy.open(path, signal);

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
