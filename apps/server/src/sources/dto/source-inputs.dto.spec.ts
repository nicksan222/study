import { expect, test } from 'vite-plus/test';

import { replaceSourceInputSchema, requestProcessingInputSchema } from './source-inputs.dto.ts';

test('processing and replacement share a positive source ID and exact revision', () => {
  const revision = { id: 9007199254740993n, expectedRevision: 2 };
  const replacement = { ...revision, name: '', bytes: Uint8Array.of(0, 255) };

  expect(requestProcessingInputSchema.parse(replacement)).toStrictEqual(revision);
  expect(replaceSourceInputSchema.parse(replacement)).toStrictEqual(replacement);

  for (const change of [{ id: 0n }, { expectedRevision: 0 }, { expectedRevision: 1.5 }]) {
    expect(requestProcessingInputSchema.safeParse({ ...revision, ...change }).success).toBe(false);
    expect(replaceSourceInputSchema.safeParse({ ...replacement, ...change }).success).toBe(false);
  }

  expect(replaceSourceInputSchema.safeParse(revision).success).toBe(false);
  expect(replaceSourceInputSchema.safeParse({ ...replacement, bytes: 'AP8=' }).success).toBe(false);
});
