import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { allDependencies } from '../../api/protocol.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import type { Transaction } from './database.service.ts';
import { DatabaseService } from './database.service.ts';
import type { ChangeHint } from './database.types.ts';
import { DatabaseEngine } from './engines/database-engine.ts';
import { LocalEngine } from './engines/local.engine.ts';
import { projects } from './schema.ts';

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

test('rolled-back savepoints expire and do not advance outer revision counters', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const before = await database.revisions();

    await database.transaction(['projects'], async (tx) => {
      let stale: Transaction | undefined;
      let lateInsert: (() => unknown) | undefined;

      await expect(
        tx.transaction(['projects'], async (nested) => {
          stale = nested;
          const query = nested.orm
            .insert(projects)
            .values({ name: 'Late', created_at: 1n, updated_at: 1n });

          lateInsert = () => query.run();
          await nested.orm
            .insert(projects)
            .values({ name: 'Discarded', created_at: 1n, updated_at: 1n });

          throw new Error('Cancel');
        })
      ).rejects.toThrow('Cancel');

      expect(() => stale!.orm).toThrow('transaction scope has ended');
      expect(lateInsert).toThrow('transaction scope has ended');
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

test('unfinished savepoints roll back before the next reader enters', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();

  try {
    await module.init();
    const db = module.get(DatabaseService);
    const transaction = db.read((tx) => {
      void tx.transaction([], async (nested) => {
        await nested.orm
          .insert(projects)
          .values({ name: 'Unfinished', created_at: 1n, updated_at: 1n });
        entered.resolve();
        await finish.promise;
      });
    });
    const read = db.read((tx) => tx.orm.select().from(projects).all());

    await entered.promise;
    finish.resolve();
    await expect(transaction).rejects.toThrow('active nested scope');
    expect(await read).toEqual([]);
  } finally {
    finish.resolve();
    await module.close();
  }
});

test('the library replicates on open and after each commit that changed it', async () => {
  /** A local library whose every exchange reports rows pulled from a remote. */
  class Replicated extends LocalEngine {
    override async open(...args: Parameters<LocalEngine['open']>) {
      return { ...(await super.open(...args)), sync: async () => ({ pulled: true }) };
    }
  }

  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  })
    .overrideProvider(DatabaseEngine)
    .useValue(new Replicated())
    .compile();
  const observed: ChangeHint[] = [];

  module.get(ChangeFeedService).subscribe((change) => observed.push(change));
  await module.init();
  const database = module.get(DatabaseService);
  // An exchange holds the connection, so it has finished once a later read returns.
  const settled = () => database.read(() => true);

  try {
    await settled();
    expect(observed).toEqual([allDependencies]);

    await settled();
    expect(observed).toEqual([allDependencies]);

    await database.transaction(['projects'], (tx) =>
      tx.orm.insert(projects).values({ name: 'Local', created_at: 1n, updated_at: 1n }).run()
    );
    await settled();
    expect(observed).toEqual([allDependencies, ['projects'], allDependencies]);
  } finally {
    await module.close();
  }
});

test('a library that fails after opening is closed and its lease released', async () => {
  let closed = false;

  /** A local library whose every transaction fails. */
  class Broken extends LocalEngine {
    override async open(...args: Parameters<LocalEngine['open']>) {
      const handle = await super.open(...args);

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
  }

  const options = DatabaseTestingModule.forRoot();
  const broken = await Test.createTestingModule({ imports: [options] })
    .overrideProvider(DatabaseEngine)
    .useValue(new Broken())
    .compile();

  await expect(broken.init()).rejects.toThrow('Broken');
  expect(closed).toBe(true);

  const next = await Test.createTestingModule({ imports: [options] }).compile();

  try {
    await next.init();
    expect(await next.get(DatabaseService).read(() => true)).toBe(true);
  } finally {
    await next.close();
  }
});
