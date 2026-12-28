import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { mutation, query, stream } from '#api/protocol';
import { binaryBytesSchema } from '#api/wire';

import { isOpen } from './code-policy.ts';

const nothing = z.object({});

const reads = { dependencies: ['system'], refresh: 'database' } as const;

test('a function and a group nobody has listed are open', () => {
  const plan = z.object({
    intentKey: z.string(),
    maxTokens: z.number(),
    sha256: binaryBytesSchema
  });

  expect(isOpen('pages', 'brandNew', mutation(plan, plan, { changes: ['pages'] }))).toBe(true);
  expect(isOpen('flashcards', 'list', query(nothing, plan, reads))).toBe(true);
});

test.each([
  ['a stream', stream(nothing, z.string())],
  ['a file', query(nothing, z.object({ bytes: binaryBytesSchema.nullable() }), reads)],
  ['a list of files', query(nothing, z.object({ files: z.array(binaryBytesSchema) }), reads)],
  [
    'a credential to save',
    mutation(z.object({ apiKey: z.string() }), nothing, { changes: ['auth'] })
  ],
  [
    'a credential inside a list',
    query(nothing, z.array(z.object({ refreshToken: z.string().nullable() })), reads)
  ]
])('%s closes a new function by itself', (_, procedure) => {
  expect(isOpen('flashcards', 'brandNew', procedure)).toBe(false);
});
