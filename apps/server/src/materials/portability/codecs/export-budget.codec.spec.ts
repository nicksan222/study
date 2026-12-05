import { expect, test } from 'vite-plus/test';

import { stringify } from '../../../core/workflows/schema-json.service.ts';
import { exportBudget } from './export-budget.codec.ts';

test('counts actual UTF-8 bytes for escaped text, non-ASCII text and exported bigint IDs', () => {
  const value = {
    é: [9007199254740993n, '測定🫛', '"\\\n\u0001\uD800', undefined, false],
    omitted: undefined
  };
  const size = new TextEncoder().encode(stringify(value)).byteLength;
  const budget = exportBudget(size);

  budget.consume(value);
  expect(budget.remaining()).toBe(0);
  expect(() => exportBudget(size - 1).consume(value)).toThrow(
    expect.objectContaining({ kind: 'invalid_input' })
  );
});

test('rejects deeply nested data before exhausting the byte budget', () => {
  let value: unknown = 'leaf';

  for (let index = 0; index < 65; index++) value = [value];

  const budget = exportBudget(4096);

  expect(() => budget.consume(value)).toThrow(
    expect.objectContaining({ kind: 'invalid_input', message: expect.stringContaining('nesting') })
  );
  expect(budget.remaining()).toBeGreaterThan(0);
});
