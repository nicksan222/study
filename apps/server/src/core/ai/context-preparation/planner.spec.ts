import { describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import type { Document } from '../../../sources/entities/document.entity.ts';
import { plainBlock } from '../../../sources/support/document.shared.ts';
import { planSourcePassages, serializedBytes, splitTextRanges } from './planner.ts';

const page: Document = {
  blocks: [plainBlock('paragraph', 'Mitochondria produce ATP.', { type: 'authored' })],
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

describe('planSourcePassages', () => {
  test('plans documents whose references hold bigints', () => {
    const plan = planSourcePassages({
      documents: [
        {
          key: 'page',
          name: 'Biology',
          reference: { versionId: 9007199254740993n },
          document: page
        }
      ],
      referenceSchema: z.object({ versionId: z.bigint() }),
      selection: { mode: 'complete' }
    });

    expect(plan.pieces[0]?.passages[0]).toMatchObject({
      reference: { versionId: 9007199254740993n },
      text: 'Mitochondria produce ATP.'
    });
    expect(serializedBytes({ versionId: 9007199254740993n })).toBe(
      '{"versionId":"9007199254740993"}'.length
    );
  });
});

test('keeps a Unicode surrogate pair together while splitting bounded passages', () => {
  const text = 'a🧬b';

  expect(splitTextRanges(text, 2).map(({ start, end }) => text.slice(start, end))).toEqual([
    'a',
    '🧬',
    'b'
  ]);
});
