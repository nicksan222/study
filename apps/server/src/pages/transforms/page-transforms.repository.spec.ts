import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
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

  expect(() =>
    database.transaction(['pages'], (tx) => {
      expect(transforms.requestTransform(tx, input).request).toMatchObject({
        id: key.requestId,
        cancelled: false
      });

      throw new Error('Cancel the database write');
    })
  ).toThrow('Cancel the database write');
  expect(database.read((tx) => transforms.findTransform(tx, key))).toBeNull();

  database.transaction(['pages'], (tx) => {
    transforms.requestTransform(tx, input);
    transforms.changeTransform(tx, { ...key, eventId: 'retry', cancel: false, errorKind: null });
    transforms.changeTransform(tx, { ...key, cancel: true, errorKind: 'cancelled' });
  });

  expect(database.read((tx) => transforms.transform(tx, key))).toMatchObject({
    eventId: 'retry',
    cancelled: true,
    errorKind: 'cancelled'
  });
});
