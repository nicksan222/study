import { expect, test } from 'vite-plus/test';

import { sourcePageInputSchema } from './list-sources.dto.ts';

test('source pages require a bounded limit and preserve 64-bit cursors', () => {
  expect(sourcePageInputSchema.parse({ limit: 20, before: 9007199254740993n })).toStrictEqual({
    limit: 20,
    before: 9007199254740993n
  });

  for (const limit of [0, -1, 101, 1.5, Infinity]) {
    expect(sourcePageInputSchema.safeParse({ limit }).success).toBe(false);
  }

  expect(sourcePageInputSchema.safeParse({}).success).toBe(false);
  expect(sourcePageInputSchema.safeParse({ limit: 1, before: 0n }).success).toBe(false);
});
