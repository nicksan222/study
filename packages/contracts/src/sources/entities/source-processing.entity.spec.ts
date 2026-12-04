import { expect, test } from 'vite-plus/test';

import { sourceProcessingSchema } from './source-processing.entity.ts';

test('source processing identities require a positive revision and a request id', () => {
  const value = {
    sourceId: 9007199254740993n,
    revision: 2,
    requestId: 'ingest-2',
    documentId: null
  };

  expect(sourceProcessingSchema.parse(value)).toStrictEqual(value);
  expect(sourceProcessingSchema.safeParse({ ...value, revision: 0 }).success).toBe(false);
  expect(sourceProcessingSchema.safeParse({ ...value, requestId: '' }).success).toBe(false);
});
