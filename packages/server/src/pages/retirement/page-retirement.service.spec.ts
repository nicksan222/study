import { Test } from '@nestjs/testing';
import { createBlock } from '@study/server/api';
import type { Block } from '@study/server/api';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { AuthModule } from '#auth';
import { CoreModule } from '#core';
import { BunAiModule } from '#core/ai/bun';
import { Clock } from '#core/clock';
import { SettingsModule } from '#settings';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { TestClock } from '../../../test/testing/test-clock.ts';
import type { CreatePageInput } from '../dto/create-page.dto.ts';
import { PagesModule } from '../pages.module.ts';
import { PagesService } from '../pages.service.ts';
import { PageRetirementService } from './page-retirement.service.ts';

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

test('retires older history bodies and deletes a Page with a matching preview token', async () => {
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
  const pages = module.get(PagesService);
  const retirement = module.get(PageRetirementService);
  const page = await pages.create(standalone('History'));

  clock.adjust(10);
  await pages.save({
    pageId: page.id,
    expectedVersionId: page.version!.id,
    key: crypto.randomUUID(),
    document: document([paragraph('alpha second')])
  });

  const preview = await retirement.previewHistory({ pageId: page.id, keepLatest: 1 });

  expect(preview.versionIds).toStrictEqual([page.version!.id]);
  await expect(
    retirement.retireHistory({ pageId: page.id, keepLatest: 1, token: 'stale' })
  ).rejects.toMatchObject({ kind: 'invalid_input' });
  expect(
    await retirement.retireHistory({ pageId: page.id, keepLatest: 1, token: preview.token })
  ).toMatchObject({ versionIds: [page.version!.id] });

  const deletion = await retirement.previewDeletion({ id: page.id });

  await retirement.delete({ pageId: page.id, token: deletion.token });
  await expect(pages.get({ id: page.id })).rejects.toThrow(
    expect.objectContaining({ kind: 'not_found' })
  );
});
