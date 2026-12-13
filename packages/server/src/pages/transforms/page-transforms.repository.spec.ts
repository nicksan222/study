import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { PageTransformsRepository } from './page-transforms.repository.ts';
import type { TransformIntent } from './page-transforms.repository.types.ts';

test('keeps generation attempts and cancellation within the caller’s transaction', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [PageTransformsRepository]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();

  const database = module.get(DatabaseService);
  const transforms = module.get(PageTransformsRepository);
  const input: TransformIntent = {
    contextRequestId: 'generation-context',
    title: 'Cell cycles',
    operations: ['summarize'],
    noteId: null,
    instruction: 'Keep the original headings'
  };
  const key = { requestId: 'document/generation-context' };

  await expect(
    database.transaction(['pages'], async (tx) => {
      expect((await transforms.requestTransform(tx, input)).request).toMatchObject({
        id: key.requestId,
        cancelled: false
      });

      throw new Error('Cancel the database write');
    })
  ).rejects.toThrow('Cancel the database write');
  expect(await database.read((tx) => transforms.findTransform(tx, key))).toBeNull();

  await database.transaction(['pages'], async (tx) => {
    await transforms.requestTransform(tx, input);
    await transforms.changeTransform(tx, {
      ...key,
      eventId: 'retry',
      cancel: false,
      errorKind: null
    });
    await transforms.changeTransform(tx, { ...key, cancel: true, errorKind: 'cancelled' });
  });

  expect(await database.read((tx) => transforms.transform(tx, key))).toMatchObject({
    eventId: 'retry',
    cancelled: true,
    errorKind: 'cancelled'
  });
});
