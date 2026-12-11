import { expect, test } from 'vite-plus/test';

import { visionDocument } from './vision.decoder.ts';

test('vision transcription preserves page anchors and rejects incomplete or reordered pages', () => {
  const pages = [
    { page: 1, blocks: [{ kind: 'heading' as const, text: 'First' }] },
    { page: 2, blocks: [{ kind: 'paragraph' as const, text: 'Second' }] }
  ];
  const document = visionDocument(pages, 2);
  const invalid = expect.objectContaining({ kind: 'invalid_input' });

  expect(document.blocks.map((block) => block.anchor)).toStrictEqual([
    { type: 'page', page: 1 },
    { type: 'page', page: 2 }
  ]);
  expect(document.meta.pageCount).toBe(2);
  expect(document.meta.omissions).toStrictEqual(['provider_structure', 'layout', 'embedded_media']);
  expect(() => visionDocument(pages.slice(0, 1), 2)).toThrow(invalid);
  expect(() => visionDocument([...pages].reverse(), 2)).toThrow(invalid);
});
