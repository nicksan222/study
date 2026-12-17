import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { allDependencies } from '../../api/protocol.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import type { Transaction } from './database.service.ts';
import { DatabaseService } from './database.service.ts';
import type { ChangeHint } from './database.types.ts';
import { Db } from './db.ts';
import { DatabaseEngine } from './engines/database-engine.ts';
import type { SyncResult } from './engines/database-engine.ts';
import { LocalEngine } from './engines/local.engine.ts';
import { temporaryDirectory } from './files.ts';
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

test('Nest opens the library through a local SQLite provider and closes it on shutdown', async () => {
  class LibraryDriver extends LocalEngine {
    opens = 0;

    override open(...args: Parameters<LocalEngine['open']>) {
      this.opens++;

      return super.open(...args);
    }
  }

  const driver = new LibraryDriver();
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  })
    .overrideProvider(DatabaseEngine)
    .useValue(driver)
    .compile();

  await module.init();
  const database = module.get(DatabaseService);

  try {
    await database.read((tx) => tx.orm.select().from(projects).all());
    expect(driver.opens).toBe(1);
  } finally {
    await module.close();
  }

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

test('copy writes the committed library and refuses copies past the size bound', async () => {
  await using directory = await temporaryDirectory('study-copy-');
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();
  const copy = directory.path + '/copy.sqlite';

  try {
    await module.init();
    const db = module.get(DatabaseService);

    await db.transaction(['projects'], (tx) =>
      tx.orm.insert(projects).values({ name: 'Copied', created_at: 1n, updated_at: 1n }).run()
    );
    await db.copy(copy, 64 * 1024 * 1024);

    const copied = await Db.openSnapshot(copy);

    try {
      expect(copied.orm.select({ name: projects.name }).from(projects).all()).toEqual([
        { name: 'Copied' }
      ]);
    } finally {
      copied.close();
    }

    await expect(db.copy(copy, 1)).rejects.toThrow('size bound');
  } finally {
    await module.close();
  }
});

test('remote rows refresh every read, and a failed exchange never fails a commit', async () => {
  class Replicated extends LocalEngine {
    exchanges = 0;
    exchange: () => Promise<SyncResult> = async () => ({ pulled: false });

    override async open(...args: Parameters<LocalEngine['open']>) {
      const handle = await super.open(...args);

      return {
        ...handle,
        sync: () => {
          this.exchanges++;

          return this.exchange();
        }
      };
    }
  }

  const engine = new Replicated();
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  })
    .overrideProvider(DatabaseEngine)
    .useValue(engine)
    .compile();

  await module.init();
  const database = module.get(DatabaseService);
  const observed: ChangeHint[] = [];

  module.get(ChangeFeedService).subscribe((change) => observed.push(change));

  try {
    // Opening the library starts the first exchange without a caller.
    await database.read(() => true);
    expect(engine.exchanges).toBe(1);
    expect(observed).toEqual([]);

    engine.exchange = async () => ({ pulled: true });
    await database.sync();
    expect(observed).toEqual([allDependencies]);

    engine.exchange = () => Promise.reject(new Error('Offline'));
    await expect(database.sync()).rejects.toThrow('Offline');

    await database.transaction(['projects'], (tx) =>
      tx.orm.insert(projects).values({ name: 'Offline', created_at: 1n, updated_at: 1n }).run()
    );

    // The commit's own exchange runs before this read and fails without reaching a caller.
    expect(
      await database.read((tx) => tx.orm.select({ name: projects.name }).from(projects).all())
    ).toEqual([{ name: 'Offline' }]);
    expect(engine.exchanges).toBe(4);
    expect(observed).toEqual([allDependencies, ['projects']]);
  } finally {
    await module.close();
  }
});
