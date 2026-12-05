import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { jsonDigest, parseStored, stringify } from './schema-json.service.ts';

test('restores nested bigints and preserves numeric text in the same record', () => {
  const schema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('draft'), id: z.string() }),
    z.object({
      type: z.literal('saved'),
      id: z.bigint(),
      labels: z.array(z.string()),
      parent: z.bigint().nullable()
    })
  ]);
  const saved = { type: 'saved', id: 9007199254740993n, labels: ['13'], parent: null };

  expect(parseStored(schema, stringify(saved))).toEqual(saved);
  expect(parseStored(schema, '{"type":"draft","id":"13"}')).toEqual({ type: 'draft', id: '13' });
  expect(() => parseStored(schema, '{"type":"saved","id":"no"}')).toThrow();
  expect(jsonDigest(saved)).toBe(jsonDigest({ ...saved, id: String(saved.id) }));
});
