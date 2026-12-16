import { Test } from '@nestjs/testing';
import { plainBlock } from '@study/server/api';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import type { CreatePageInput } from './dto/create-page.dto.ts';
import { PagesRepository } from './pages.repository.ts';

test('rolls back both the Page version and its creation receipt if the transaction fails', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [PagesRepository]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const database = module.get(DatabaseService);
  const repository = module.get(PagesRepository);
  const input: CreatePageInput = {
    createKey: crypto.randomUUID(),
    title: 'Uncommitted',
    inputs: [],
    citations: [],
    document: {
      blocks: [plainBlock('paragraph', 'Mitosis is cell division.', { type: 'authored' })],
      meta: {
        extractor: null,
        extractorVersion: 1,
        provider: null,
        durationMs: null,
        pageCount: null,
        refiners: [],
        waitingFor: [],
        corrected: false,
        omissions: []
      }
    }
  };

  await expect(
    database.transaction(['pages'], async (tx) => {
      await repository.on(tx).create(input);

      throw new Error('Cancel the database write');
    })
  ).rejects.toThrow('Cancel the database write');
  expect(await database.read((tx) => repository.on(tx).count({ archived: false }))).toBe(0n);

  const committed = await database.transaction(['pages'], (tx) =>
    repository.on(tx).create({ ...input, title: 'Committed' })
  );

  expect(committed.title).toBe('Committed');
  expect(committed.version?.document.blocks[0]?.text).toBe('Mitosis is cell division.');
});
