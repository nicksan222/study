import { createBlock } from '@study/contracts';
import type { Block, CreatePageInput } from '@study/contracts';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { PageRetirementService } from './page-retirement.service.ts';
import { PagesService } from './pages.service.ts';

const apps: TestApp[] = [];

const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

const paragraph = (text: string) =>
  createBlock({ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] });

const document = (blocks: Block[]) => ({ blocks, meta });

const standalone = (title: string, text = 'alpha evidence'): CreatePageInput => ({
  createKey: crypto.randomUUID(),
  inputs: [],
  citations: [],
  title,
  document: document([paragraph(text)])
});

async function open() {
  const clock = new TestClock(1_000_000);
  const app = await createTestApp({ clock });

  apps.push(app);

  return { app, clock, retirement: app.get(PageRetirementService), pages: app.get(PagesService) };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('PagesService', () => {
  test('creates, saves, lists and reads Page versions, retaining a conflicting save', async () => {
    const { pages, clock } = await open();
    const input = standalone('Cells');
    const page = pages.create(input);

    expect(pages.create(input)).toStrictEqual(page);
    expect(page.version).not.toBeNull();
    expect(pages.get({ id: page.id })).toStrictEqual(page);

    clock.adjust(10);
    const save = {
      pageId: page.id,
      expectedVersionId: page.version!.id,
      key: crypto.randomUUID(),
      document: document([paragraph('alpha revised')])
    };
    const saved = pages.save(save);

    expect(saved).toMatchObject({ outcome: 'saved', replayed: false });
    expect(pages.save(save)).toMatchObject({ outcome: 'saved', replayed: true });
    expect(
      pages.save({ ...save, key: crypto.randomUUID(), expectedVersionId: page.version!.id })
    ).toMatchObject({
      outcome: 'conflict',
      replayed: false,
      currentVersionId: saved.submittedVersionId
    });

    const latest = pages.version({ id: saved.submittedVersionId });

    expect(latest.document.blocks.map((block) => block.text)).toStrictEqual(['alpha revised']);
    expect(pages.versions({ pageId: page.id, limit: 10 }).items).toHaveLength(3);
    expect(pages.list({ limit: 10, archived: false }).items.map((item) => item.id)).toStrictEqual([
      page.id
    ]);
    expect(pages.count({ archived: false })).toBe(1n);
  });

  test('captures one merge request per intent and rejects a changed intent under its key', async () => {
    const { pages } = await open();
    const versions = ['First', 'Second'].map(
      (title) => pages.create(standalone(title)).version!.id
    );
    const input = {
      key: crypto.randomUUID(),
      title: 'Combined',
      versions,
      instruction: '',
      language: 'english' as const
    };
    const request = pages.merge(input);

    expect(pages.merge(input)).toStrictEqual(request);
    expect(pages.merges({}).map((item) => item.id)).toContain(request.id);
    expect(() => pages.merge({ ...input, title: 'Other' })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect(pages.transform({ requestId: request.id })).toMatchObject({
      id: request.id,
      resultVersionId: null
    });
  });

  test('retires older history bodies and deletes a Page with a matching preview token', async () => {
    const { pages, clock, retirement } = await open();
    const page = pages.create(standalone('History'));

    clock.adjust(10);
    pages.save({
      pageId: page.id,
      expectedVersionId: page.version!.id,
      key: crypto.randomUUID(),
      document: document([paragraph('alpha second')])
    });

    const preview = retirement.previewHistory({ pageId: page.id, keepLatest: 1 });

    expect(preview.versionIds).toStrictEqual([page.version!.id]);
    await expect(
      retirement.retireHistory({ pageId: page.id, keepLatest: 1, token: 'stale' })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(
      await retirement.retireHistory({ pageId: page.id, keepLatest: 1, token: preview.token })
    ).toMatchObject({ versionIds: [page.version!.id] });

    const deletion = retirement.previewDeletion({ id: page.id });

    await retirement.delete({ pageId: page.id, token: deletion.token });
    expect(() => pages.get({ id: page.id })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
  });
});
