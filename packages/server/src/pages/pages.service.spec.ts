import { Test } from '@nestjs/testing';
import { createBlock } from '@study/server/api';
import type { Block } from '@study/server/api';
import { describe, expect, onTestFinished, test } from 'vite-plus/test';

import { AuthModule } from '#auth';
import { CoreModule } from '#core';
import { BunAiModule } from '#core/ai/bun';
import { Clock } from '#core/clock';
import { SettingsModule } from '#settings';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { TestClock } from '../../test/testing/test-clock.ts';
import type { CreatePageInput } from './dto/create-page.dto.ts';
import { PagesModule } from './pages.module.ts';
import { PagesService } from './pages.service.ts';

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
  const module = await Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(),
      BunAiModule,
      CoreModule,
      AuthModule,
      SettingsModule,
      PagesModule
    ]
  })
    .overrideProvider(Clock)
    .useValue(clock)
    .compile();

  onTestFinished(() => module.close());
  await module.init();

  return { clock, pages: module.get(PagesService) };
}

describe('PagesService', () => {
  test('creates, saves, lists and reads Page versions, retaining a conflicting save', async () => {
    const { pages, clock } = await open();
    const input = standalone('Cells');
    const page = await pages.create(input);

    expect(await pages.create(input)).toStrictEqual(page);
    expect(page.version).not.toBeNull();
    expect(await pages.get({ id: page.id })).toStrictEqual(page);

    clock.adjust(10);
    const save = {
      pageId: page.id,
      expectedVersionId: page.version!.id,
      key: crypto.randomUUID(),
      document: document([paragraph('alpha revised')])
    };
    const saved = await pages.save(save);

    expect(saved).toMatchObject({ outcome: 'saved', replayed: false });
    expect(await pages.save(save)).toMatchObject({ outcome: 'saved', replayed: true });
    expect(
      await pages.save({ ...save, key: crypto.randomUUID(), expectedVersionId: page.version!.id })
    ).toMatchObject({
      outcome: 'conflict',
      replayed: false,
      currentVersionId: saved.submittedVersionId
    });

    const latest = await pages.version({ id: saved.submittedVersionId });

    expect(latest.document.blocks.map((block) => block.text)).toStrictEqual(['alpha revised']);
    const allVersions = (await pages.versions({ pageId: page.id, limit: 10 })).items;
    const firstVersions = await pages.versions({ pageId: page.id, limit: 1 });

    expect(allVersions).toHaveLength(3);
    expect(firstVersions.items).toStrictEqual(allVersions.slice(0, 1));
    expect(
      await pages.versions({ pageId: page.id, limit: 10, cursor: firstVersions.nextCursor! })
    ).toEqual({ items: allVersions.slice(1), nextCursor: null });
    expect(
      (await pages.list({ limit: 10, archived: false })).items.map((item) => item.id)
    ).toStrictEqual([page.id]);
    expect(await pages.count({ archived: false })).toBe(1n);
  });

  test('captures one merge request per intent and rejects a changed intent under its key', async () => {
    const { pages } = await open();
    const versions = await Array.fromAsync(
      ['First', 'Second'],
      async (title) => (await pages.create(standalone(title))).version!.id
    );
    const input = {
      key: crypto.randomUUID(),
      title: 'Combined',
      versions,
      instruction: '',
      language: 'english' as const
    };
    const request = await pages.merge(input);

    expect(await pages.merge(input)).toStrictEqual(request);
    expect((await pages.merges({})).map((item) => item.id)).toContain(request.id);
    await expect(pages.merge({ ...input, title: 'Other' })).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect(await pages.transform({ requestId: request.id })).toMatchObject({
      id: request.id,
      resultVersionId: null
    });
  });
});
