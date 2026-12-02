import { plainBlock } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Tests durable document creation and guarded material description updates.          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies retry receipts and description concurrency against real SQLite.               │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses public feature services and the shared server test harness.                         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';

import { Pages } from '#server/features/pages/index';

const document = {
  blocks: [plainBlock('paragraph', '', { type: 'authored' })],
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

test.server.stable(
  'empty document creation replays its exact key and descriptions use guarded independent metadata',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const pages = await (await feature(Pages.layer)).use(Pages);
    const input = {
      title: 'Untitled document',
      document,
      createKey: 'empty-document-create',
      inputs: [],
      citations: []
    };
    const original = await pages.create(input);
    const replay = await pages.create(input);

    assert.strictEqual(replay.id, original.id);
    assert.ok(original.version);
    assert.ok(replay.version);
    assert.strictEqual(replay.version.id, original.version.id);
    assert.strictEqual(original.version.pageId, original.id);
    assert.strictEqual(original.sections, 0);
    const sectioned = await pages.create({
      ...input,
      title: 'Cell division',
      createKey: 'sectioned-document-create',
      document: {
        ...document,
        blocks: [
          plainBlock('heading', 'Phases', { type: 'authored' }),
          plainBlock('paragraph', 'Mitosis has four phases.', { type: 'authored' }),
          plainBlock('heading', 'Checkpoints', { type: 'authored' })
        ]
      }
    });

    assert.strictEqual(sectioned.sections, 2);
    await expect(pages.create({ ...input, title: 'Different intent' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    const description = await pages.updateMetadata({
      id: original.id,
      title: original.title,
      expectedTitle: original.title,
      description: 'A short summary',
      expectedDescription: null
    });

    assert.ok(description.description === 'A short summary');
    assert.strictEqual(description.headVersionId, original.version.id);
    await expect(
      pages.updateMetadata({
        id: original.id,
        title: original.title,
        expectedTitle: original.title,
        description: 'Stale overwrite',
        expectedDescription: null
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    assert.ok(
      (
        await pages.updateMetadata({
          id: original.id,
          title: original.title,
          expectedTitle: original.title,
          description: null,
          expectedDescription: 'A short summary'
        })
      ).description === null
    );
  }
);
