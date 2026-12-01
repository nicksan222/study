import { plainBlock } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies exact citation locations and atomic provenance validation with SQLite.    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Rejects mismatched source anchors without committing derived content.                  │
 * │ - Preserves exact citation evidence when canonical locations match.                      │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses public feature services and isolated SQLite fixtures without external providers.    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';

import { Pages } from '#server/features/pages/index';
import { deletionDocument } from '#testing/material-deletion';

test.server.stable(
  'exact citations reject mismatched source anchors without committing a page',
  async ({ feature, expect }) => {
    const pages = await (await feature(Pages.layer)).use(Pages);
    const document = deletionDocument('Exact evidence');
    const block = plainBlock('paragraph', 'Exact evidence', { type: 'page', page: 3 });

    document.blocks = [block];
    const evidence = await pages.create({
      createKey: 'citation-evidence',
      title: 'Evidence',
      document,
      inputs: [],
      citations: []
    });
    const input = { kind: 'page' as const, versionId: evidence.version!.id };
    const citation = {
      marker: 1,
      input,
      anchor: block.anchor,
      target: { blockId: block.id, start: 0, end: block.text.length },
      quote: block.text
    };
    const creation = {
      createKey: 'cited-page',
      title: 'Cited page',
      document: deletionDocument('Answer [1]'),
      inputs: [input],
      citations: [citation]
    };

    await expect(
      pages.create({
        ...creation,
        citations: [{ ...citation, anchor: { type: 'page', page: 999 } }]
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(await pages.count({ archived: false })).toBe(1n);
    expect((await pages.create(creation)).version?.citations).toStrictEqual([citation]);
    expect(await pages.count({ archived: false })).toBe(2n);
  }
);
