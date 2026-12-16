import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import type { ChangeHint } from './change-feed.types.ts';
import type { Transaction } from './database.service.ts';
import { DatabaseService } from './database.service.ts';
import { LocalSqlite, SqliteStrategy } from './live-database.ts';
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
