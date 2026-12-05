import { pageIdSchema } from '@study/contracts';
import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { modelInput, modelJson, sortedJson } from './assistant-json.ts';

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

test('canonicalizes replay arguments independently of property order while preserving array order', () => {
  const first = modelJson({ pages: [9n, 2n], target: { note: 12n, active: true } });
  const equivalent = modelJson({ target: { active: true, note: 12n }, pages: [9n, 2n] });
  const reordered = modelJson({ pages: [2n, 9n], target: { note: 12n, active: true } });

  expect(first).toStrictEqual({ pages: ['9', '2'], target: { note: '12', active: true } });
  expect(sortedJson(first)).toBe(sortedJson(equivalent));
  expect(sortedJson(first)).not.toBe(sortedJson(reordered));
});
