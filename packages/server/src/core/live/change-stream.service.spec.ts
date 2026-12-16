import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { ChangeFeedService } from '../database/change-feed.service.ts';
import { ChangeStreamService } from './change-stream.service.ts';

test('subscribes before the first read and releases a waiting read on cancellation', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [ChangeStreamService]
  }).compile();
  const stop = new AbortController();

  try {
    await module.init();
    const changes = await module.get(ChangeStreamService).open(stop.signal);

    module.get(ChangeFeedService).publish(['notes']);
    await expect(changes.next()).resolves.toEqual({ done: false, value: ['notes'] });
    module.get(ChangeFeedService).publish('external');
    await expect(changes.next()).resolves.toEqual({ done: false, value: 'external' });

    const waiting = changes.next();

    stop.abort();
    await expect(waiting).resolves.toMatchObject({ done: true });
  } finally {
    stop.abort();
    await module.close();
  }
});
