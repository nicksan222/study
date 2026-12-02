/** @file Checks citation grounding, excerpt bounds and ranking of note evidence catalogs. */

import type { ContentSnapshotId, SourceId } from '@study/contracts';
import { createEvidenceCatalog } from '@study/server';
import { test } from '@study/testing';

test.unit.stable(
  'citations only resolve excerpts exposed by search',
  ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const catalog = createEvidenceCatalog([
      {
        key: '1:2',
        reference: { sourceId: 1n as SourceId, documentId: 2n as ContentSnapshotId },
        name: 'Notes',
        blocks: [{ text: 'alpha beta' }, { text: 'gamma' }]
      }
    ]);

    assert.throws(() => catalog.citations('Answer [1]'));
    assert.ok(catalog.search('alpha')[0]?.text === '[1] alpha beta');
    expect(catalog.citations('Answer [1]')).toStrictEqual([
      {
        marker: 1,
        reference: { sourceId: 1n, documentId: 2n },
        blockOrdinal: 0,
        quote: 'alpha beta'
      }
    ]);
    assert.throws(() => catalog.citations('Answer [2]'));
    expect(catalog.citations('Plain answer')).toStrictEqual([]);
  }
);

test.unit.stable(
  'bounds excerpts and deduplicates captured documents',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const catalog = createEvidenceCatalog([]);
    const document = {
      key: '1:2',
      reference: { sourceId: 1n as SourceId, documentId: 2n as ContentSnapshotId },
      name: 'Notes',
      blocks: Array.from({ length: 250 }, () => ({ text: 'a'.repeat(2000) }))
    };

    catalog.addDocument(document);
    catalog.addDocument(document);
    const hits = catalog.search('a');

    assert.strictEqual(hits.length, 10);
    assert.strictEqual(hits[0]!.text.length, 1004);
    assert.throws(() => catalog.citations('Answer [101]'));
  }
);

test.unit.stable(
  'evidence ranking preserves case-insensitive scores, marker ties and empty queries',
  ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const catalog = createEvidenceCatalog([
      {
        key: 'ranking',
        reference: 'version',
        name: 'Notes',
        blocks: [{ text: 'ALPHA' }, { text: 'beta alpha' }, { text: 'Alpha beta' }]
      }
    ]);

    expect(catalog.search('  ')).toStrictEqual([]);
    assert.throws(() => catalog.citations('[2]'));
    expect(catalog.search(' alpha BETA ').map((hit) => hit.id)).toStrictEqual(['2', '3', '1']);
    expect(catalog.citations('[2]')).toStrictEqual([
      { marker: 2, reference: 'version', blockOrdinal: 1, quote: 'beta alpha' }
    ]);
  }
);
