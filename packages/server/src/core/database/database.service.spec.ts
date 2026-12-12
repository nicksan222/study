import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import type { ChangeHint } from './change-feed.types.ts';
import { DatabaseService } from './database.service.ts';
import { projects } from './schema.ts';

test('advances revisions and publishes hints only for committed changes', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const observed: ChangeHint[] = [];
    const before = database.revisions();

    module.get(ChangeFeedService).subscribe((change) => observed.push(change));

    expect(() =>
      database.transaction(['projects'], (tx) => {
        tx.orm
          .insert(projects)
          .values({ name: 'Rolled back', created_at: 1n, updated_at: 1n })
          .run();

        throw new Error('Rollback');
      })
    ).toThrow('Rollback');
    expect(database.revisions()).toEqual(before);
    expect(observed).toEqual([]);

    database.transaction(['projects'], (tx) =>
      tx.orm.insert(projects).values({ name: 'Kept', created_at: 1n, updated_at: 1n }).run()
    );

    expect(database.revisions().scopes.projects).toBe((before.scopes.projects ?? 0n) + 1n);
    expect(observed).toEqual([['projects']]);
  } finally {
    await module.close();
  }
});
