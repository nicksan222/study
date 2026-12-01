/** @file Supplies canonical document fixtures for context preparation behavior tests. */

import type { Document } from '@study/contracts';
import { plainBlock } from '@study/contracts';

export function document(texts: string[]): Document {
  return {
    blocks: texts.map((text) => plainBlock('paragraph', text, { type: 'authored' })),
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
}
