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
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const input = {
      title: 'Untitled document',
      document,
      createKey: 'empty-document-create',
      inputs: [],
      citations: []
    };
    const original = await rpc.call('pages.create', input);
    const replay = await rpc.call('pages.create', input);

    assert.strictEqual(replay.id, original.id);
    assert.ok(original.version);
    assert.ok(replay.version);
    assert.strictEqual(replay.version.id, original.version.id);
    assert.strictEqual(original.version.pageId, original.id);
    await expect(
      rpc.call('pages.create', { ...input, title: 'Different intent' })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const description = await rpc.call('pages.updateMetadata', {
      id: original.id,
      title: original.title,
      expectedTitle: original.title,
      description: 'A short summary',
      expectedDescription: null
    });

    assert.ok(description.description === 'A short summary');
    assert.strictEqual(description.headVersionId, original.version.id);
    await expect(
      rpc.call('pages.updateMetadata', {
        id: original.id,
        title: original.title,
        expectedTitle: original.title,
        description: 'Stale overwrite',
        expectedDescription: null
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    assert.ok(
      (
        await rpc.call('pages.updateMetadata', {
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
