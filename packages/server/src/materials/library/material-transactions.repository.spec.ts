import { assert, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { DrizzleQueryError } from '#core/database/index';

import { materialIntegrity } from './material-transactions.repository.ts';

test('maps SQLite constraints by numeric code even through nested Drizzle query errors', async () => {
  const sqlite = Object.assign(new Error('opaque SQLite error'), { errcode: 2067 });
  const inner = new DrizzleQueryError('insert', [], sqlite);
  const failure = new DrizzleQueryError('publish', [], inner);

  await expect(
    materialIntegrity(() => {
      throw failure;
    })
  ).rejects.toThrow(expect.objectContaining({ kind: 'invalid_input', cause: failure }));
});

test('keeps validation causes and lets unrelated storage errors propagate', async () => {
  const parsed = z.string().safeParse(null);

  assert(parsed.success === false);

  await expect(
    materialIntegrity(() => {
      throw parsed.error;
    })
  ).rejects.toThrow(expect.objectContaining({ kind: 'invalid_input', cause: parsed.error }));

  const busy = Object.assign(new Error('opaque SQLite error'), { errcode: 5 });

  await expect(
    materialIntegrity(() => {
      throw busy;
    })
  ).rejects.toThrow(busy);
});
