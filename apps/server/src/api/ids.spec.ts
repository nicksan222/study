import { expect, test } from 'vite-plus/test';

import { projectIdSchema } from './ids.ts';

test('project IDs are positive signed 64-bit integers', () => {
  expect(projectIdSchema.parse(1n)).toBe(1n);
  expect(projectIdSchema.parse(9223372036854775807n)).toBe(9223372036854775807n);

  for (const value of [0n, 9223372036854775808n, 1])
    expect(projectIdSchema.safeParse(value).success).toBe(false);
});
