import { Test } from '@nestjs/testing';
import { materialVersionIdSchema } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { NoveltyReviewAgent } from './novelty-review.agent.ts';

test('compares candidate and history data but returns only bounded duplicate references', async () => {
  const module = await Test.createTestingModule({ providers: [NoveltyReviewAgent] }).compile();

  try {
    const agent = module.get(NoveltyReviewAgent);
    const versionId = materialVersionIdSchema.parse(9007199254740993n);
    const candidate = { kind: 'flashcards', cards: [{ front: 'ATP?', back: 'Energy carrier' }] };
    const history = {
      limited: false,
      items: [{ versionId, key: 'ATP', prompt: 'Old private text' }]
    };

    expect(JSON.parse(agent.prompt(agent.input.parse({ history, candidate })))).toStrictEqual({
      history: {
        ...history,
        items: [{ versionId: String(versionId), key: 'ATP', prompt: 'Old private text' }]
      },
      candidate
    });
    const duplicate = { index: 0, reason: 'history_duplicate' };

    expect(
      agent.output.parse({ duplicates: [{ ...duplicate, quote: 'Old private text' }] })
    ).toEqual({
      duplicates: [duplicate]
    });
    expect(
      agent.output.safeParse({ duplicates: [{ index: -1, reason: duplicate.reason }] }).success
    ).toBe(false);
  } finally {
    await module.close();
  }
});
