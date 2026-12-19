import { callTool } from '@nestjs/ai/testing';
import { Test } from '@nestjs/testing';
import { createBlock } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { AppModule } from '#app';
import { BunModule } from '#bun';
import { NotesService } from '#notes';

import { PagesService } from '../pages.service.ts';

test('creates a page for a notebook and refuses an assistant chat as its owner', async ({
  onTestFinished
}) => {
  const module = await Test.createTestingModule({
    imports: [AppModule.forRoot({ databasePath: ':memory:', modelUpdateNotices: false }, BunModule)]
  }).compile();

  onTestFinished(() => module.close());
  module.useLogger(false);
  await module.init();
  const notes = module.get(NotesService);
  const notebook = await notes.create({ title: 'Biology' });
  const chat = await notes.noteAssistant({ noteId: notebook.id });
  const draft = {
    createKey: crypto.randomUUID(),
    title: 'Mitosis',
    document: {
      blocks: [
        createBlock({
          type: 'paragraph',
          inlines: [{ type: 'text', text: 'Cells divide', marks: [] }]
        })
      ],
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
    },
    inputs: [],
    citations: []
  };

  await expect(
    callTool(module, 'create_page', { ...draft, noteId: chat.id.toString() })
  ).rejects.toMatchObject({ cause: { kind: 'not_found' } });
  await expect(
    callTool(module, 'create_page', { ...draft, noteId: notebook.id.toString() })
  ).resolves.toMatchObject({ title: 'Mitosis' });
  expect(
    (await module.get(PagesService).list({ noteId: notebook.id, limit: 10, archived: false })).items
  ).toMatchObject([{ title: 'Mitosis' }]);
});
