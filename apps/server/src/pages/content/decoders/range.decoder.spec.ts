import { plainBlock } from '@study/server/api';
import type { Document } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { validRange } from './range.decoder.ts';

test('permits a quote within a nonempty captured range that keeps Unicode characters intact', () => {
  const block = plainBlock('paragraph', 'A🧬B', { type: 'authored' });
  const document: Document = {
    blocks: [block],
    meta: {
      extractor: null,
      extractorVersion: 1,
      provider: null,
      durationMs: null,
      pageCount: null,
      refiners: [],
      waitingFor: [],
      corrected: false,
      omissions: []
    }
  };
  const range = { blockId: block.id, start: 1, end: 3 };

  expect(validRange(document, range, '🧬')).toBe(true);
  expect(validRange(document, range, 'A')).toBe(false);
  expect(validRange(document, { ...range, end: 2 })).toBe(false);
  expect(validRange(document, { ...range, end: 1 })).toBe(false);
});
