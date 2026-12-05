import { createBlock } from '@study/server/api';
import type { BlockContent } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import type { PageTransformOutput } from '../dto/page-transform-model.dto.ts';
import { canonicalPageTransformOutput } from './page-transform-output.decoder.ts';

test('reuses unchanged block identities once and resolves report ordinals in output order', () => {
  const content = {
    type: 'paragraph',
    inlines: [{ type: 'text', text: 'Repeated', marks: [] }]
  } satisfies BlockContent;
  const first = createBlock(content);
  const second = createBlock(content);
  const output = {
    blocks: [content, content, content],
    notes: [{ kind: 'limit', explanation: 'Three repeated blocks', blockOrdinals: [2, 0] }]
  } satisfies PageTransformOutput;

  const { document, report } = canonicalPageTransformOutput(output, [first, second]);
  const ids = document.blocks.map(({ id }) => id);

  expect(ids.slice(0, 2)).toEqual([first.id, second.id]);
  expect(new Set(ids).size).toBe(3);
  expect(report.notes[0]?.blockIds).toEqual([ids[2], ids[0]]);
});
