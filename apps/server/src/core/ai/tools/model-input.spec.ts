import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { pageIdSchema } from '../../../api/ids.ts';
import { modelInput } from './model-input.ts';

test('round-trips an exact note tool identifier through its model transport schema', () => {
  const schema = modelInput(z.object({ id: pageIdSchema }));
  const id = pageIdSchema.parse(9007199254740993n);
  const encoded = { id: '9007199254740993' };

  expect(z.encode(schema, { id })).toEqual(encoded);
  expect(z.decode(schema, encoded)).toEqual({ id });
});

test('retains nested identifier constraints and defaults when decoding model arguments', () => {
  const schema = modelInput(
    z.object({ pages: z.array(pageIdSchema).min(1), exact: pageIdSchema.nullable().default(null) })
  );
  const id = pageIdSchema.parse(9007199254740995n);

  expect(schema.parse({ pages: [String(id)] })).toStrictEqual({ pages: [id], exact: null });
  expect(schema.safeParse({ pages: [] }).success).toBe(false);
  expect(schema.safeParse({ pages: ['0'] }).success).toBe(false);
});
