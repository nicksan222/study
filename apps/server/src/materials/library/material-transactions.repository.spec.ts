import { assert, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { DrizzleQueryError } from '../../core/database/index.ts';
import { materialIntegrity } from './material-transactions.repository.ts';

test('maps SQLite constraints by numeric code even through nested Drizzle query errors', () => {
  const sqlite = Object.assign(new Error('opaque SQLite error'), { errcode: 2067 });
  const inner = new DrizzleQueryError('insert', [], sqlite);
  const failure = new DrizzleQueryError('publish', [], inner);

  expect(() =>
    materialIntegrity(() => {
      throw failure;
    })
  ).toThrow(expect.objectContaining({ kind: 'invalid_input', cause: failure }));
});

test('keeps validation causes and lets unrelated storage errors propagate', () => {
  const parsed = z.string().safeParse(null);

  assert(parsed.success === false);

  expect(() =>
    materialIntegrity(() => {
      throw parsed.error;
    })
  ).toThrow(expect.objectContaining({ kind: 'invalid_input', cause: parsed.error }));

  const busy = Object.assign(new Error('opaque SQLite error'), { errcode: 5 });

  expect(() =>
    materialIntegrity(() => {
      throw busy;
    })
  ).toThrow(busy);
});
