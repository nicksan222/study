import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { ChangeFeedService } from './change-feed.service.ts';
import type { Change } from './change-feed.service.ts';

test('one failing listener cannot stop the remaining listeners from receiving hints', async () => {
  const module = await Test.createTestingModule({ providers: [ChangeFeedService] }).compile();

  try {
    const feed = module.get(ChangeFeedService);
    const received: Change[] = [];

    feed.subscribe(() => {
      throw new Error('Listener failed');
    });
    const unsubscribe = feed.subscribe((change) => received.push(change));

    feed.publish(['notes']);
    unsubscribe();
    feed.publish('external');
    expect(received).toEqual([['notes']]);
  } finally {
    await module.close();
  }
});
