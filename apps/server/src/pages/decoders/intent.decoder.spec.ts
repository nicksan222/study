import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { intentHash } from './intent.decoder.ts';

test('hashes nested keys independently of order and preserves exact version IDs', () => {
  const versionId = 9007199254740993n;
  const current = { noteId: 7n, pageId: 8n, input: { kind: 'page', versionId } };
  const reordered = { input: { versionId, kind: 'page' }, pageId: 8n, noteId: 7n };
  const schema = z.record(z.string(), z.unknown());

  expect(intentHash(schema, current)).toBe(intentHash(schema, reordered));
  expect(
    intentHash(schema, { ...current, input: { kind: 'page', versionId: 9007199254740992n } })
  ).not.toBe(intentHash(schema, current));
});
