import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { preferences } from '../core/database/index.ts';
import { ThemesRepository } from './themes.repository.ts';

test('replaces an invalid stored selection without changing other preferences', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [ThemesRepository]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const database = module.get(DatabaseService);
  const repository = module.get(ThemesRepository);
  const otherPreference = { scope: 'workspace', key: 'selected', value: '"workspace"' };

  database.transaction([], (tx) =>
    tx.orm
      .insert(preferences)
      .values([otherPreference, { scope: 'theme', key: 'selected', value: 'true' }])
      .run()
  );
  expect(database.read((tx) => repository.selected(tx))).toBeNull();

  database.transaction([], (tx) => repository.select(tx, 'reading'));

  expect(database.read((tx) => repository.selected(tx))).toBe('reading');
  expect(database.read((tx) => tx.orm.select().from(preferences).all())).toContainEqual(
    otherPreference
  );
});
