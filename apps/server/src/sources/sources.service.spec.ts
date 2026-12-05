import { WorkflowEvents } from '@nestjs/workflows';
import { sourceIdSchema, sourceIngestionWorkflow, StudyError } from '@study/contracts';
import type { Source } from '@study/contracts';
import { createAiMock } from '@study/testing';
import { filter, firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp, TestOverride } from '../../test/testing/create-test-app.ts';
import { AGENT_INVOCATIONS } from '../core/ai/agent-invocations.tokens.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { sql } from '../core/database/index.ts';
import { OutboxDispatcher } from '../core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { PdfTextConversionAgent } from './agents/pdf-text-conversion.agent.ts';
import { VisionTranscriptionAgent } from './agents/vision-transcription.agent.ts';
import { SourceRetirementService, SourcesService } from './sources.service.ts';

const apps: TestApp[] = [];

const bytes = (value: string) => new TextEncoder().encode(value);

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

const pdf = () => Bun.file(new URL('decoders/fixtures/two-pages.pdf', import.meta.url)).bytes();

/** A PNG signature and header chunk: enough to be recognized as an image. */
const png = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0
]);

async function open(overrides: readonly TestOverride[] = []) {
  const clock = new TestClock(1_000_000);
  const app = await createTestApp({ clock, overrides });

  apps.push(app);

  return { app, clock, sources: app.get(SourcesService), database: app.get(DatabaseService) };
}

/** Dispatches pending events and waits for every run of `workflow` to settle. */
async function settle(app: TestApp, workflow: string) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow });

  return Promise.allSettled(runs.map((run) => control.result(run.id)));
}

function events(app: TestApp, type: string, source: Source): number {
  return app
    .get(DatabaseService)
    .read((tx) =>
      tx.orm
        .all<{ payload: string }>(sql`SELECT payload FROM workflow_events WHERE type = ${type}`)
        .filter((row) => JSON.parse(row.payload).sourceId === String(source.id))
    ).length;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('SourcesService', () => {
  test('creates, reads, pages and counts sources by recency', async () => {
    const { app, sources, clock } = await open();
    const project = app.get(ProjectsService).create({ name: 'Physics' });
    const first = sources.create({ name: 'first.txt', bytes: bytes('One'), projectId: project.id });

    clock.adjust(1000);
    const second = sources.create({ name: 'second.md', bytes: bytes('# Two'), projectId: null });

    expect(first).toMatchObject({ kind: 'text', origin: 'attachment', sizeBytes: 3n, uri: null });
    expect(sources.get({ id: first.id })).toStrictEqual(first);
    expect(sources.count({ projectId: project.id })).toBe(1n);
    expect(first.projectId).toBe(project.id);
    const page = sources.list({ limit: 1 });

    expect(page.items.map((item) => item.id)).toStrictEqual([second.id]);
    expect(
      sources.list({ limit: 1, before: page.next! }).items.map((item) => item.id)
    ).toStrictEqual([first.id]);

    const unknown = { id: sourceIdSchema.parse(999n) };

    expect(sources.find(unknown)).toBeNull();
    expect(() => sources.get(unknown)).toThrow(missing);
    expect(() => sources.addLink({ url: 'ftp://example.test/', projectId: null })).toThrow(invalid);
  });

  test('extracts text into a published document and exports exact revisions', async () => {
    const { app, sources } = await open();
    const source = sources.create({
      name: 'notes.md',
      bytes: bytes('# Title\n\nBody'),
      projectId: null
    });
    const [run] = await settle(app, 'sources.ingestion');

    expect(run?.status).toBe('fulfilled');
    const extraction = sources.currentExtraction({ id: source.id });

    expect(extraction?.document.blocks.map((block) => block.text)).toStrictEqual(['Title', 'Body']);
    expect(sources.sourceProcessing({ id: source.id })).toMatchObject({
      revision: 1,
      documentId: extraction!.snapshotId
    });
    expect(events(app, 'SourceIndexed', source)).toBe(1);
    expect(sources.sourceExport({ id: source.id }).bytes).toStrictEqual(bytes('# Title\n\nBody'));

    const replaced = sources.replaceSource({
      id: source.id,
      expectedRevision: 1,
      name: 'notes.md',
      bytes: bytes('Second')
    });

    expect(replaced.revision).toBe(2);
    expect(() =>
      sources.replaceSource({ id: source.id, expectedRevision: 1, name: 'x.md', bytes: bytes('x') })
    ).toThrow(invalid);
    await settle(app, 'sources.ingestion');
    expect(sources.exportRevision({ sourceId: source.id, revision: 1n }).bytes).toStrictEqual(
      bytes('# Title\n\nBody')
    );
    expect(sources.exportRevision({ sourceId: source.id, revision: 2n }).bytes).toStrictEqual(
      bytes('Second')
    );
    expect(sources.extractions({ sourceId: source.id, limit: 10 }).items).toHaveLength(2);
  });

  test('empty content fails once and keeps the original bytes', async () => {
    const { app, sources } = await open();
    const created = [
      sources.create({ name: 'blank.txt', bytes: bytes(' \n\t'), projectId: null }),
      sources.create({ name: 'empty.html', bytes: bytes('<main></main>'), projectId: null })
    ];
    const runs = await settle(app, 'sources.ingestion');

    expect(runs.map((run) => run.status)).toStrictEqual(['rejected', 'rejected']);

    for (const run of runs)
      expect(run.status === 'rejected' && String(run.reason)).toContain(
        'Source extraction contains no readable content'
      );

    for (const source of created) {
      expect(events(app, 'SourceProcessingFailed', source)).toBe(1);
      expect(sources.currentExtraction({ id: source.id })).toBeNull();
      expect(sources.sourceExport({ id: source.id }).bytes.byteLength).toBe(
        Number(source.sizeBytes)
      );
    }
  });

  test('unsupported audio keeps the original recording and emits one failure notice', async () => {
    const { app, sources } = await open();
    const recording = bytes('RIFF0000WAVE');
    const source = sources.create({ name: 'lecture.wav', bytes: recording, projectId: null });

    expect(source.kind).toBe('audio');
    expect(await settle(app, 'sources.ingestion')).toMatchObject([{ status: 'rejected' }]);
    expect(sources.currentExtraction({ id: source.id })).toBeNull();
    expect(sources.sourceExport({ id: source.id }).bytes).toStrictEqual(recording);
    expect(events(app, 'SourceProcessingFailed', source)).toBe(1);
    expect(events(app, 'SourceIndexed', source)).toBe(0);
  });

  test('links are fetched once and decoded from the fetched page', async () => {
    const { app, sources } = await open();
    let requests = 0;
    await using site = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => {
        requests++;

        return new Response('<main><h1>Page</h1><p>Text</p></main>', {
          headers: { 'content-type': 'text/html' }
        });
      }
    });
    const url = new URL('/page', site.url).href;
    const source = sources.addLink({ url, projectId: null });

    expect(source).toMatchObject({ kind: 'link', origin: 'web', uri: url });
    const [run] = await settle(app, 'sources.ingestion');

    expect(run?.status).toBe('fulfilled');
    expect(requests).toBe(1);
    expect(
      sources.currentExtraction({ id: source.id })?.document.blocks.map((block) => block.text)
    ).toStrictEqual(['Page', 'Text']);
  });

  test('transcribes a PDF with the preferred conversion strategy', async () => {
    using mock = createAiMock();
    const { app, sources } = await open([{ provide: AGENT_INVOCATIONS, useValue: mock.runtime }]);
    const original = await pdf();

    mock.next(app.get(PdfTextConversionAgent), {
      input: {
        prompt: 'Transcribe all 2 page(s) in order.',
        data: original.toBase64(),
        mediaType: 'application/pdf'
      },
      output: {
        pages: [
          { page: 1, blocks: [{ kind: 'heading', text: 'Cells' }] },
          { page: 2, blocks: [{ kind: 'paragraph', text: 'Mitosis divides the nucleus.' }] }
        ]
      }
    });
    const source = sources.create({ name: 'cells.pdf', bytes: original, projectId: null });
    const [run] = await settle(app, 'sources.ingestion');

    expect(run?.status).toBe('fulfilled');
    expect(
      sources
        .currentExtraction({ id: source.id })
        ?.document.blocks.map((block) => [block.kind, block.text, block.anchor])
    ).toStrictEqual([
      ['heading', 'Cells', { type: 'page', page: 1 }],
      ['paragraph', 'Mitosis divides the nucleus.', { type: 'page', page: 2 }]
    ]);
    mock.verify();
  });

  test('transcribes an image with the vision agent', async () => {
    using mock = createAiMock();
    const { app, sources } = await open([{ provide: AGENT_INVOCATIONS, useValue: mock.runtime }]);

    mock.next(app.get(VisionTranscriptionAgent), {
      input: {
        prompt: 'Transcribe all 1 page(s) in order.',
        data: png.toBase64(),
        mediaType: 'image/png'
      },
      output: { pages: [{ page: 1, blocks: [{ kind: 'list_item', text: 'Prophase' }] }] }
    });
    const source = sources.create({ name: 'board.png', bytes: png, projectId: null });
    const [run] = await settle(app, 'sources.ingestion');

    expect(source.kind).toBe('image');
    expect(run?.status).toBe('fulfilled');
    expect(sources.currentExtraction({ id: source.id })?.document).toMatchObject({
      blocks: [{ kind: 'list_item', text: 'Prophase', anchor: { type: 'page', page: 1 } }],
      meta: { extractor: 'vision', pageCount: 1, provider: 'chatgpt' }
    });
    mock.verify();
  });

  test('resumes image transcription after a committed configuration change without a failure notice', async () => {
    using mock = createAiMock();
    const { app, sources } = await open([{ provide: AGENT_INVOCATIONS, useValue: mock.runtime }]);
    const agent = app.get(VisionTranscriptionAgent);
    const input = {
      prompt: 'Transcribe all 1 page(s) in order.',
      data: png.toBase64(),
      mediaType: 'image/png'
    };

    mock.failNext(agent, { input, error: new StudyError('auth', 'Sign in to transcribe') });
    mock.next(agent, {
      input,
      output: { pages: [{ page: 1, blocks: [{ kind: 'heading', text: 'Cells' }] }] }
    });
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
    const source = sources.create({ name: 'cells.png', bytes: png, projectId: null });
    const suspended = await waiting;

    expect(sources.currentExtraction({ id: source.id })).toBeNull();
    expect(events(app, 'SourceProcessingFailed', source)).toBe(0);
    const settings = app.get(SettingsService);

    settings.saveWorkspacePreferences({
      ...settings.workspacePreferences(),
      textConversionStrategy: 'vision'
    });
    await app.get(WorkflowControlService).result(suspended.id);
    expect(sources.currentExtraction({ id: source.id })?.document.blocks[0]?.text).toBe('Cells');
    expect(events(app, 'SourceIndexed', source)).toBe(1);
    expect(events(app, 'SourceProcessingFailed', source)).toBe(0);
  });

  test('a PDF fails without a model call when the preferred strategy is unavailable', async () => {
    using mock = createAiMock();
    const { app, sources } = await open([{ provide: AGENT_INVOCATIONS, useValue: mock.runtime }]);
    const settings = app.get(SettingsService);

    settings.saveWorkspacePreferences({
      ...settings.workspacePreferences(),
      textConversionStrategy: 'missing'
    });
    const source = sources.create({ name: 'cells.pdf', bytes: await pdf(), projectId: null });
    const [run] = await settle(app, 'sources.ingestion');

    expect(run?.status === 'rejected' && String(run.reason)).toContain(
      'Conversion strategy is unavailable'
    );
    expect(events(app, 'SourceProcessingFailed', source)).toBe(1);
    expect(sources.currentExtraction({ id: source.id })).toBeNull();
    mock.verify();
  });

  test('corrections publish a corrected document and stale corrections are refused', async () => {
    const { app, sources } = await open();
    const source = sources.create({ name: 'a.txt', bytes: bytes('Helo'), projectId: null });

    await settle(app, 'sources.ingestion');
    const { documentId } = sources.processingState(source.id);
    const input = {
      id: source.id,
      documentId: documentId!,
      ordinal: 0,
      before: 'Helo',
      after: 'Hello'
    };

    expect(() => sources.correctBlock({ ...input, before: 'Other' })).toThrow(invalid);
    sources.correctBlock(input);
    expect(() => sources.correctBlock(input)).toThrow(invalid);
    const [run] = await settle(app, 'sources.correction');

    expect(run?.status).toBe('fulfilled');
    const corrected = sources.currentExtraction({ id: source.id })!;

    expect(corrected.snapshotId).not.toBe(documentId);
    expect(corrected.document.meta.corrected).toBe(true);
    expect(corrected.document.blocks[0]!.text).toBe('Hello');
    expect(() => sources.correctBlock(input)).toThrow(invalid);
  });

  test('retires unpinned history after a matching preview', async () => {
    const { app, sources } = await open();
    const retirement = app.get(SourceRetirementService);
    const source = sources.create({ name: 'a.txt', bytes: bytes('One'), projectId: null });

    await settle(app, 'sources.ingestion');
    sources.requestProcessing({ id: source.id, expectedRevision: 1 });
    expect(() => sources.requestProcessing({ id: source.id, expectedRevision: 2 })).toThrow(
      invalid
    );
    await settle(app, 'sources.ingestion');
    const preview = retirement.previewHistory({ sourceId: source.id, keepLatest: 1 });

    expect(preview.candidates).toHaveLength(1);
    await expect(
      retirement.retireHistory({ ...preview, token: '0'.repeat(64) })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    await retirement.retireHistory(preview);
    expect(sources.extractions({ sourceId: source.id, limit: 10 }).items).toHaveLength(1);
    expect(
      retirement.previewHistory({ sourceId: source.id, keepLatest: 1 }).candidates
    ).toStrictEqual([]);
  });

  test('deletes a source with its revisions after previewing what goes', async () => {
    const { app, sources } = await open();
    const retirement = app.get(SourceRetirementService);
    const source = sources.create({ name: 'a.txt', bytes: bytes('One'), projectId: null });

    await settle(app, 'sources.ingestion');
    expect(retirement.previewDeletion({ id: source.id })).toMatchObject({
      name: 'a.txt',
      revisionCount: 1n,
      extractionCount: 1n,
      blockedBy: []
    });
    expect(await retirement.delete({ id: source.id })).toBe(true);
    expect(await retirement.delete({ id: source.id })).toBe(false);
    expect(sources.find({ id: source.id })).toBeNull();
    expect(events(app, 'SourceDeleted', source)).toBe(1);
  });
});
