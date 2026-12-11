import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { ReviewSchedulerService } from './review-scheduler.service.ts';

test('schedules a first failed review in ten minutes using Unix seconds', async () => {
  const module = await Test.createTestingModule({ providers: [ReviewSchedulerService] }).compile();

  try {
    const scheduler = module.get(ReviewSchedulerService);
    const now = 1_800_000_000n;
    const unreviewed = scheduler.first(now);

    expect(unreviewed).toMatchObject({ due: now, lastReview: null, reps: 0 });
    expect(scheduler.review(unreviewed, 'again', now)).toMatchObject({
      due: now + 600n,
      lastReview: now,
      reps: 1
    });
    expect(() => scheduler.first(10n ** 25n)).toThrow('invalid review time');
  } finally {
    await module.close();
  }
});
