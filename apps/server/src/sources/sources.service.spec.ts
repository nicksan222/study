import { sourceIdSchema } from '@study/contracts';
import type { Source } from '@study/contracts';
import { sql } from '@study/db';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { OutboxDispatcher } from '../core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { SourcesService } from './sources.service.ts';

const apps: TestApp[] = [];

const bytes = (value: string) => new TextEncoder().encode(value);

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

async function open() {
  const clock = new TestClock(1_000_000);
  const app = await createTestApp({ clock });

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
    expect(sources.list({ limit: 1, before: page.next! }).items.map((item) => item.id)).toStrictEqual(
      [first.id]
    );

    const unknown = { id: sourceIdSchema.parse(999n) };

    expect(sources.find(unknown)).toBeNull();
    expect(() => sources.get(unknown)).toThrow(missing);
    expect(() => sources.addLink({ url: 'ftp://example.test/', projectId: null })).toThrow(invalid);
  });

  test('extracts text into a published document and exports exact revisions', async () => {
    const { app, sources } = await open();
    const source = sources.create({ name: 'notes.md', bytes: bytes('# Title\n\nBody'), projectId: null });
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

  test('corrections publish a corrected document and stale corrections are refused', async () => {
    const { app, sources } = await open();
    const source = sources.create({ name: 'a.txt', bytes: bytes('Helo'), projectId: null });

    await settle(app, 'sources.ingestion');
    const { documentId } = sources.processingState(source.id);
    const input = { id: source.id, documentId: documentId!, ordinal: 0, before: 'Helo', after: 'Hello' };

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
    const source = sources.create({ name: 'a.txt', bytes: bytes('One'), projectId: null });

    await settle(app, 'sources.ingestion');
    sources.requestProcessing({ id: source.id, expectedRevision: 1 });
    expect(() => sources.requestProcessing({ id: source.id, expectedRevision: 2 })).toThrow(invalid);
    await settle(app, 'sources.ingestion');
    const preview = sources.previewHistory({ sourceId: source.id, keepLatest: 1 });

    expect(preview.candidates).toHaveLength(1);
    await expect(
      sources.retireHistory({ ...preview, token: '0'.repeat(64) })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    await sources.retireHistory(preview);
    expect(sources.extractions({ sourceId: source.id, limit: 10 }).items).toHaveLength(1);
    expect(sources.previewHistory({ sourceId: source.id, keepLatest: 1 }).candidates).toStrictEqual(
      []
    );
  });

  test('deletes a source with its revisions after previewing what goes', async () => {
    const { app, sources } = await open();
    const source = sources.create({ name: 'a.txt', bytes: bytes('One'), projectId: null });

    await settle(app, 'sources.ingestion');
    expect(sources.previewDeletion({ id: source.id })).toMatchObject({
      name: 'a.txt',
      revisionCount: 1n,
      extractionCount: 1n,
      blockedBy: []
    });
    expect(await sources.delete({ id: source.id })).toBe(true);
    expect(await sources.delete({ id: source.id })).toBe(false);
    expect(sources.find({ id: source.id })).toBeNull();
    expect(events(app, 'SourceDeleted', source)).toBe(1);
  });
});
