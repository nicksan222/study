import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { intentHash } from './intent.decoder.ts';

test('preserves stored receipt digests across legacy Page and note identity names', () => {
  const versionId = 9007199254740993n;
  const current = { noteId: 7n, pageId: 8n, input: { kind: 'page', versionId } };
  const legacy = { input: { versionId, kind: 'document' }, documentId: 8n, sessionId: 7n };
  const schema = z.record(z.string(), z.unknown());

  expect(intentHash(schema, current)).toBe(intentHash(schema, legacy));
  expect(
    intentHash(schema, { ...current, input: { kind: 'page', versionId: 9007199254740992n } })
  ).not.toBe(intentHash(schema, legacy));
});
