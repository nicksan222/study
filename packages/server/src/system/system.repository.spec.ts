import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { SystemRepository } from './system.repository.ts';

test('backup scope combines tombstones from every content type', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [SystemRepository]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const database = module.get(DatabaseService);
  const repository = module.get(SystemRepository);

  await database.transaction([], async (tx) => {
    await tx.orm.run(
      sql`INSERT INTO pages (id, title, created_at, updated_at) VALUES (1, 'Page', 1, 1)`
    );
    await tx.orm.run(sql`INSERT INTO page_deletions (page_id, created_at) VALUES (1, 1)`);
    await tx.orm.run(
      sql`INSERT INTO note_deletions (note_id, operation_id, status, created_at) VALUES (1, 'note', 'pending', 1)`
    );
    await tx.orm.run(
      sql`INSERT INTO material_deletions (material_id, operation_id, selection, status, phase, created_at, completed_at) VALUES (1, 'material', '[]', 'completed', 'completed', 1, 2)`
    );
  });

  expect(await database.read((tx) => repository.backupScope(tx))).toMatchObject({
    pages: 1,
    notes: 0,
    materials: 0,
    tombstones: 3,
    historyPrunes: 0
  });
});
