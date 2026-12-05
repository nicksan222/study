import type { SourceKind } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { decoderPath } from './capability.decoder.ts';

test.each<readonly [SourceKind, string, string]>([
  ['text', 'text/html', 'html'],
  ['web', 'application/xhtml+xml', 'html'],
  ['spreadsheet', 'text/csv', 'text'],
  ['spreadsheet', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'office'],
  ['document', 'application/msword', 'none'],
  ['pdf', 'application/pdf', 'vision'],
  ['image', 'image/jpeg', 'vision'],
  ['image', 'image/svg+xml', 'none'],
  ['audio', 'audio/wav', 'none']
])('routes %s with MIME %s to %s', (kind, mime, path) => {
  expect(decoderPath({ kind, mime })).toBe(path);
});
