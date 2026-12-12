import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { parseSetting } from './settings-input.ts';

test('returns the schema output, including transformations', () => {
  const schema = z.string().trim().min(1).transform(Number);

  expect(parseSetting(schema, ' 42 ', 'Invalid number')).toBe(42);
});

test('keeps the validation failure as the cause of the settings error', () => {
  expect(() => parseSetting(z.number().min(1), 0, 'Invalid question count')).toThrow(
    expect.objectContaining({
      kind: 'invalid_input',
      message: 'Invalid question count',
      cause: expect.objectContaining({ issues: [expect.objectContaining({ minimum: 1 })] })
    })
  );
});
