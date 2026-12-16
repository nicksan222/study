import { FakeModel, overrideModels, providerError } from '@nestjs/ai/testing';
import { WorkflowEvents } from '@nestjs/workflows';
import { sourceIngestionWorkflow } from '@study/server/api';
import { createTestApp } from '@study/server/testing';
import { filter, firstValueFrom } from 'rxjs';
import { expect, test } from 'vite-plus/test';

import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import {
  settleSourceIngestion,
  sourceEventCount
} from '../../../../test/testing/source-workflows.ts';
import { SettingsService } from '../../../settings/settings.service.ts';
import { SourcesService } from '../../sources.service.ts';

const pdf = () =>
  Bun.file(new URL('../../decoders/fixtures/two-pages.pdf', import.meta.url)).bytes();

/** A PNG signature and header chunk: enough to be recognized as an image. */
const png = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0
]);

function expectTranscriptionInput(
  model: FakeModel,
  input: Uint8Array,
  mediaType: string,
  pages: number
): void {
  expect(model.calls.map(({ options }) => options.prompt)).toMatchObject([
    [
      { role: 'system' },
      {
        role: 'user',
        content: [
          { type: 'text', text: `Transcribe all ${pages} page(s) in order.` },
          { type: 'file', data: { type: 'data', data: input.toBase64() }, mediaType }
        ]
      }
    ]
  ]);
}

test('transcribes a PDF with the preferred conversion strategy', async () => {
  const original = await pdf();
  const model = new FakeModel([
    {
      object: {
        pages: [
          { page: 1, blocks: [{ kind: 'heading', text: 'Cells' }] },
          { page: 2, blocks: [{ kind: 'paragraph', text: 'Mitosis divides the nucleus.' }] }
        ]
      }
    }
  ]);
  await using app = await createTestApp({
    configure: (builder) => overrideModels(builder, { tiny: model })
  });
  const sources = app.get(SourcesService);

  const source = await sources.create({ name: 'cells.pdf', bytes: original, projectId: null });
  const [run] = await settleSourceIngestion(app);

  expect(run?.status).toBe('fulfilled');
  expect(
    (await sources.currentExtraction({ id: source.id }))?.document.blocks.map((block) => [
      block.kind,
      block.text,
      block.anchor
    ])
  ).toStrictEqual([
    ['heading', 'Cells', { type: 'page', page: 1 }],
    ['paragraph', 'Mitosis divides the nucleus.', { type: 'page', page: 2 }]
  ]);
  expectTranscriptionInput(model, original, 'application/pdf', 2);
});

test('transcribes an image with the vision agent', async () => {
  const model = new FakeModel([
    { object: { pages: [{ page: 1, blocks: [{ kind: 'list_item', text: 'Prophase' }] }] } }
  ]);
  await using app = await createTestApp({
    configure: (builder) => overrideModels(builder, { medium: model })
  });
  const sources = app.get(SourcesService);

  const source = await sources.create({ name: 'board.png', bytes: png, projectId: null });
  const [run] = await settleSourceIngestion(app);

  expect(source.kind).toBe('image');
  expect(run?.status).toBe('fulfilled');
  expect((await sources.currentExtraction({ id: source.id }))?.document).toMatchObject({
    blocks: [{ kind: 'list_item', text: 'Prophase', anchor: { type: 'page', page: 1 } }],
    meta: { extractor: 'vision', pageCount: 1, provider: 'chatgpt' }
  });
  expectTranscriptionInput(model, png, 'image/png', 1);
});

test('resumes image transcription after a committed configuration change without a failure notice', async () => {
  const model = new FakeModel([
    providerError(401),
    { object: { pages: [{ page: 1, blocks: [{ kind: 'heading', text: 'Cells' }] }] } }
  ]);
  await using app = await createTestApp({
    configure: (builder) => overrideModels(builder, { medium: model })
  });
  const sources = app.get(SourcesService);
  const waiting = firstValueFrom(
    app
      .get(WorkflowEvents)
      .events$.pipe(
        filter(
          (event) =>
            event.type === 'workflow-suspended' && event.workflow === sourceIngestionWorkflow
        )
      )
  );
  const source = await sources.create({ name: 'cells.png', bytes: png, projectId: null });
  const suspended = await waiting;

  expect(await sources.currentExtraction({ id: source.id })).toBeNull();
  expect(await sourceEventCount(app, 'SourceProcessingFailed', source.id)).toBe(0);
  const settings = app.get(SettingsService);

  await settings.saveWorkspacePreferences({
    ...(await settings.workspacePreferences()),
    textConversionStrategy: 'vision'
  });
  await app.get(WorkflowControlService).result(suspended.id);
  expect((await sources.currentExtraction({ id: source.id }))?.document.blocks[0]?.text).toBe(
    'Cells'
  );
  expect(await sourceEventCount(app, 'SourceIndexed', source.id)).toBe(1);
  expect(await sourceEventCount(app, 'SourceProcessingFailed', source.id)).toBe(0);
});

test('a PDF fails without a model call when the preferred strategy is unavailable', async () => {
  const model = new FakeModel();
  await using app = await createTestApp({
    configure: (builder) => overrideModels(builder, { tiny: model })
  });
  const sources = app.get(SourcesService);
  const settings = app.get(SettingsService);

  await settings.saveWorkspacePreferences({
    ...(await settings.workspacePreferences()),
    textConversionStrategy: 'missing'
  });
  const source = await sources.create({ name: 'cells.pdf', bytes: await pdf(), projectId: null });
  const [run] = await settleSourceIngestion(app);

  expect(run?.status === 'rejected' && String(run.reason)).toContain(
    'Conversion strategy is unavailable'
  );
  expect(await sourceEventCount(app, 'SourceProcessingFailed', source.id)).toBe(1);
  expect(await sources.currentExtraction({ id: source.id })).toBeNull();
  expect(model.calls).toHaveLength(0);
});
