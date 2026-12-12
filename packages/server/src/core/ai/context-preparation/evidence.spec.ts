import { expect, test } from 'vite-plus/test';

import { createEvidenceCatalog, createPassageEvidenceCatalog } from './evidence.ts';

test('exposes only cited passages that were supplied or returned by search', () => {
  const catalog = createPassageEvidenceCatalog(
    [
      {
        marker: 1,
        reference: 'chapter',
        blockOrdinal: 5,
        name: 'Biology',
        quote: 'Cells use ATP.'
      },
      {
        marker: 2,
        reference: 'chapter',
        blockOrdinal: 6,
        name: 'Biology',
        quote: 'Mitochondria make ATP.'
      },
      {
        marker: 3,
        reference: 'lecture',
        blockOrdinal: 2,
        name: 'Lecture',
        quote: 'Mitosis divides the nucleus.'
      }
    ],
    { initiallyExposed: new Set([1]) }
  );

  expect(() => catalog.citations('[2]')).toThrow('Output cites unavailable evidence');
  expect(catalog.search('mitochondria ATP').map(({ id }) => id)).toEqual(['2', '1']);
  expect(catalog.citations('[2], [1], and [2]')).toEqual([
    { marker: 2, reference: 'chapter', blockOrdinal: 6, quote: 'Mitochondria make ATP.' },
    { marker: 1, reference: 'chapter', blockOrdinal: 5, quote: 'Cells use ATP.' }
  ]);
  expect(() => catalog.citations('[3]')).toThrow('Output cites unavailable evidence');
});

test('preserves marker numbers when duplicate documents are added', () => {
  const original = {
    key: 'first',
    reference: 'chapter',
    name: 'Biology',
    blocks: [{ text: 'Cells use ATP.' }]
  };
  const catalog = createEvidenceCatalog([original]);

  catalog.addDocument(original);
  catalog.addDocument({
    key: 'second',
    reference: 'lecture',
    name: 'Lecture',
    blocks: [{ text: 'Mitochondria make ATP.' }]
  });

  expect(catalog.search('ATP').map(({ id }) => id)).toEqual(['1', '2']);
  expect(catalog.citations('[2]').map(({ reference }) => reference)).toEqual(['lecture']);
});
