import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { SettingsRepository } from './settings.repository.ts';
import type { CatalogSnapshot } from './settings.repository.types.ts';

describe('SettingsRepository', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let repository: SettingsRepository;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot()],
      providers: [SettingsRepository]
    }).compile();
    await module.init();
    database = module.get(DatabaseService);
    repository = module.get(SettingsRepository);
  });

  afterEach(() => module?.close());

  test('patches only defined keys and replaces only the selected scope', async () => {
    await database.transaction([], async (tx) => {
      await repository.replace(tx, 'appearance', { noteWidth: 'wide', contrast: 110 });
      await repository.replace(tx, 'app', { zoomPercent: 125 });
      await repository.patch(tx, 'appearance', { noteWidth: undefined, contrast: 95 });
    });

    expect(await database.read((tx) => repository.preference(tx, 'appearance'))).toEqual({
      noteWidth: 'wide',
      contrast: 95
    });

    await database.transaction([], (tx) => repository.replace(tx, 'appearance', { contrast: 120 }));

    expect(await database.read((tx) => repository.preference(tx, 'appearance'))).toEqual({
      contrast: 120
    });
    expect(await database.read((tx) => repository.preference(tx, 'app'))).toEqual({
      zoomPercent: 125
    });
  });

  test('stores complete catalog snapshots and keeps the previous snapshot on rollback', async () => {
    const snapshot: CatalogSnapshot = {
      catalog: { anthropic: ['claude-haiku-4', 'claude-haiku-5'] },
      chatAccount: null,
      suggestions: { anthropic: { tiny: 'claude-haiku-5' } },
      identities: {
        anthropic: [
          { id: 'claude-haiku-5', canonical: 'claude-haiku-5', releaseDate: '2026-03-20' }
        ]
      },
      recommendations: [
        {
          tier: 'tiny',
          provider: 'anthropic',
          previousModel: 'claude-haiku-4',
          model: 'claude-haiku-5'
        }
      ],
      dismissed: []
    };

    expect(await database.read((tx) => repository.catalogSnapshot(tx))).toEqual({
      catalog: {},
      recommendations: [],
      dismissed: []
    });
    await database.transaction([], (tx) => repository.saveCatalogSnapshot(tx, snapshot));

    async function dismissAndCancel() {
      await database.transaction([], async (tx) => {
        await repository.saveCatalogSnapshot(tx, {
          ...snapshot,
          dismissed: snapshot.recommendations
        });

        throw new Error('Cancel update');
      });
    }

    await expect(dismissAndCancel()).rejects.toThrow('Cancel update');
    expect(await database.read((tx) => repository.catalogSnapshot(tx))).toEqual(snapshot);
  });
});
