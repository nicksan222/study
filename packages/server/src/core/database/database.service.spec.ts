import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { syncServer } from '../../../test/testing/support/index.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import type { Transaction } from './database.service.ts';
import { DatabaseService } from './database.service.ts';
import type { ChangeHint } from './database.types.ts';
import { Db } from './db.ts';
import { temporaryDirectory } from './files.ts';
import { LocalSqlite } from './local-sqlite.strategy.ts';
import { projects, syncBinding } from './schema.ts';
import { SqliteStrategy } from './sqlite-driver.ts';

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
  class LibraryDriver extends LocalSqlite {
    opens = 0;

    override open(...args: Parameters<LocalSqlite['open']>) {
      this.opens++;

      return super.open(...args);
    }
  }

  const driver = new LibraryDriver();
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  })
    .overrideProvider(SqliteStrategy)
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

test('a plain library keeps its data once bound, and publishes the scopes a pull changed', async () => {
  await using remote = await syncServer();
  await using dir = await temporaryDirectory('study-replicate-');
  const sync = { url: remote.url, token: '' };
  const device = async (name: string, synced: boolean) => {
    const path = `${dir.path}/${name}.db`;

    if (synced) await (await Db.openSynced(path)).close();

    const module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot(path)]
    }).compile();

    await module.init();

    return Object.assign(module.get(DatabaseService), {
      hints: module.get(ChangeFeedService),
      [Symbol.asyncDispose]: () => module.close()
    });
  };
  await using laptop = await device('laptop', true);
  await using phone = await device('phone', false);
  const observed: ChangeHint[] = [];
  const project = (name: string, database = laptop) =>
    database.transaction(['projects'], (tx) =>
      tx.orm.insert(projects).values({ name, created_at: 1n, updated_at: 1n }).run()
    );
  const names = (database: DatabaseService) =>
    database.read((tx) => tx.orm.select({ name: projects.name }).from(projects).all());

  await project('Cells');
  await project('Atoms', phone);
  expect(await phone.replicate(sync)).toBe(false);
  await phone.transaction(['settings'], (tx) =>
    tx.orm
      .insert(syncBinding)
      .values({ id: 1, provider: 'turso', url: '', token: '', database_name: 'library' })
      .run()
  );
  await phone.reopen();

  for (const database of [laptop, phone, laptop]) expect(await database.replicate(sync)).toBe(true);

  phone.hints.subscribe((change) => observed.push(change));
  await project('DNA');
  await laptop.replicate(sync);
  await phone.replicate(sync);

  expect(observed).toEqual([['projects']]);

  for (const database of [laptop, phone])
    expect((await names(database)).map(({ name }) => name).toSorted()).toEqual([
      'Atoms',
      'Cells',
      'DNA'
    ]);
});
