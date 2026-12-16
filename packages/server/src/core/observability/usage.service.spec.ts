import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { Clock } from '../clock/clock.service.ts';
import { UsageRepository } from './usage.repository.ts';
import { UsageService } from './usage.service.ts';

test('reports reconciled usage by provider and excludes rounds outside the requested window', async () => {
  let time = 0;
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [UsageRepository, UsageService]
  })
    .overrideProvider(Clock)
    .useValue({ now: () => time })
    .compile();

  try {
    await module.init();
    const usage = module.get(UsageService);
    const round = { runId: 'run', agent: 'review', model: 'model', provider: 'chatgpt' };

    await usage.record({ ...round, usage: { inputTokens: 100 } });
    time = 2 * 86_400_000;
    await usage.record({ ...round, usage: { inputTokens: 3, cachedInputTokens: 10 } });
    await usage.record({ ...round, usage: { outputTokens: 8, reasoningTokens: 2 } });
    await usage.record({ ...round, provider: 'other', usage: { inputTokens: 9 } });

    const report = await usage.report({ days: 1, provider: 'chatgpt' });

    expect(report.generatedAt).toBe(time);
    expect(report.totals).toMatchObject({
      input: 3,
      cacheRead: 0,
      output: 8,
      reasoning: 2,
      requests: 2,
      runs: 1,
      incomplete: 1
    });
    expect(report.providers).toEqual(['chatgpt', 'other']);
    expect(report.models).toEqual([expect.objectContaining({ key: 'model', provider: 'chatgpt' })]);
    await expect(usage.report({ days: 0 })).rejects.toThrow('Usage window');
  } finally {
    await module.close();
  }
});
