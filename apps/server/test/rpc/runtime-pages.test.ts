/** @file Verifies authored Pages over the real HTTP runtime. */

import { createBlock } from '@study/contracts';
import { sql } from '@study/db';
import { test } from '@study/testing';

function authoredPage() {
  const block = createBlock({
    type: 'paragraph',
    inlines: [{ type: 'text', text: 'HTTP authored 😀', marks: ['strong'] }]
  });

  return {
    createKey: 'http-document',
    title: 'HTTP authored',
    inputs: [],
    citations: [],
    document: {
      blocks: [block],
      meta: {
        extractor: null,
        extractorVersion: 0,
        provider: null,
        durationMs: null,
        pageCount: null,
        refiners: [],
        waitingFor: [],
        corrected: false,
        omissions: []
      }
    }
  };
}

test.server.stable(
  'authored pages replay creation and export an exact saved version',
  async ({ rpc: { call }, server, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const input = authoredPage();
    const page = await call('pages.create', input);

    assert.ok(page.version);
    expect((await call('pages.create', input)).id).toBe(page.id);
    const saved = await call('pages.save', {
      pageId: page.id,
      expectedVersionId: page.version.id,
      key: 'http-save',
      document: input.document
    });

    assert.ok(saved.outcome === 'saved');
    const version = await call('pages.version', { id: saved.submittedVersionId });

    expect((await call('pages.exportVersion', { id: version.id })).format).toBe('canonical_json');
    expect(
      server.store.db.orm.get(sql`SELECT count(*) AS n FROM materials WHERE kind='document'`)?.n
    ).toBe(0n);
    expect(server.store.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable('page metadata rejects stale edits', async ({ rpc: { call }, expect }) => {
  const page = await call('pages.create', authoredPage());
  const rename = {
    id: page.id,
    title: 'HTTP renamed',
    description: 'Independent authored metadata',
    expectedTitle: page.title,
    expectedDescription: null
  };

  expect((await call('pages.updateMetadata', rename)).title).toBe(rename.title);
  await expect(
    call('pages.updateMetadata', { ...rename, title: 'Stale rename', description: null })
  ).rejects.toMatchObject({ kind: 'invalid_input' });
});

test.server.stable(
  'page annotations resolve by ID and exact version',
  async ({ rpc: { call }, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const input = authoredPage();
    const page = await call('pages.create', input);

    assert.ok(page.version);
    const version = await call('pages.version', { id: page.version.id });
    const annotation = await call('pages.createAnnotation', {
      target: {
        pageId: page.id,
        range: {
          versionId: version.id,
          snapshotId: version.snapshotId,
          blockId: input.document.blocks[0]!.id,
          start: 0,
          end: 4
        }
      },
      kind: 'note',
      note: 'HTTP exact note'
    });

    expect((await call('pages.annotation', { id: annotation.annotation.id })).note).toBe(
      'HTTP exact note'
    );
    const annotations = await call('pages.annotations', {
      pageId: page.id,
      versionId: version.id,
      limit: 10,
      includeDeleted: false
    });

    expect(annotations.items.map((item) => item.note)).toEqual(['HTTP exact note']);
  }
);

test.server.stable(
  'archiving a page changes its catalog membership',
  async ({ rpc: { call }, expect }) => {
    const page = await call('pages.create', authoredPage());

    await call('pages.archive', { id: page.id, archived: true });

    expect((await call('pages.pages', { limit: 10, archived: false })).items).toHaveLength(0);
    expect((await call('pages.pages', { limit: 10, archived: true })).items[0]?.id).toBe(page.id);
  }
);
