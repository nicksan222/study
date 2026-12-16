import { Test } from '@nestjs/testing';
import { createTestApp } from '@study/server/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { eq, workflowEvents } from '#core/database/index';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { settleSourceIngestion, sourceEventCount } from '../../../test/testing/source-workflows.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { SourcesRepository } from '../sources.repository.ts';
import { SourcesService } from '../sources.service.ts';
import { createBlock } from '../support/document.shared.ts';
import { SourceRetirementRepository } from './source-retirement.repository.ts';
import { SourceRetirementService } from './source-retirement.service.ts';

const bytes = (value: string) => new TextEncoder().encode(value);

test('requires a new history confirmation when the processing request changes', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(), WorkflowTestingModule.forRoot({ retry: false })],
    providers: [SourcesRepository, SourceRetirementRepository, SourceRetirementService]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const database = module.get(DatabaseService);
  const repository = module.get(SourcesRepository);
  const retirement = module.get(SourceRetirementService);
  const source = await database.transaction(['sources'], (tx) =>
    repository.create(
      tx,
      {
        name: 'cells.txt',
        kind: 'text',
        mime: 'text/plain',
        origin: 'attachment',
        projectId: null,
        uri: null,
        bytes: new TextEncoder().encode('Cells and tissues'),
        requestId: 'original-request'
      },
      1n
    )
  );
  const input = { sourceId: source.id, keepLatest: 1 };
  const previous = await retirement.previewHistory(input);

  await database.transaction(['sources'], (tx) =>
    repository.setRequest(tx, source.id, 'new-request')
  );

  await expect(retirement.retireHistory({ ...input, token: previous.token })).rejects.toMatchObject(
    {
      kind: 'invalid_input',
      message: 'Source history preview changed'
    }
  );

  const current = await retirement.previewHistory(input);

  expect(current.token).not.toBe(previous.token);
  await expect(retirement.retireHistory({ ...input, token: current.token })).resolves.toStrictEqual(
    current
  );
  expect(
    await database.read((tx) =>
      tx.orm
        .select()
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'SourceHistoryPruned'))
        .all()
    )
  ).toStrictEqual([]);
  expect(
    await database.read(async (tx) => (await repository.requireProcessing(tx, source.id)).requestId)
  ).toBe('new-request');
});

test('retires unpinned history after a matching preview', async () => {
  await using app = await createTestApp();
  const sources = app.get(SourcesService);
  const retirement = app.get(SourceRetirementService);
  const source = await sources.create({ name: 'a.txt', bytes: bytes('One'), projectId: null });

  await settleSourceIngestion(app);
  await sources.requestProcessing({ id: source.id, expectedRevision: 1 });
  await expect(sources.requestProcessing({ id: source.id, expectedRevision: 2 })).rejects.toThrow(
    expect.objectContaining({ kind: 'invalid_input' })
  );
  await settleSourceIngestion(app);
  const preview = await retirement.previewHistory({ sourceId: source.id, keepLatest: 1 });

  expect(preview.candidates).toHaveLength(1);
  await expect(
    retirement.retireHistory({ ...preview, token: '0'.repeat(64) })
  ).rejects.toMatchObject({ kind: 'invalid_input' });
  await retirement.retireHistory(preview);
  expect((await sources.extractions({ sourceId: source.id, limit: 10 })).items).toHaveLength(1);
  expect(
    (await retirement.previewHistory({ sourceId: source.id, keepLatest: 1 })).candidates
  ).toStrictEqual([]);
});

test('keeps an older extraction and its original bytes when a page retains exact evidence', async () => {
  await using app = await createTestApp();
  const sources = app.get(SourcesService);
  const retirement = app.get(SourceRetirementService);
  const captured = bytes('Original evidence');
  const source = await sources.create({ name: 'evidence.txt', bytes: captured, projectId: null });

  await settleSourceIngestion(app);
  const original = (await sources.currentExtraction({ id: source.id }))!;
  const input = {
    sourceId: source.id,
    revision: original.revision,
    snapshotId: original.snapshotId
  };
  const page = await app.client.pages.copySource({
    ...input,
    createKey: crypto.randomUUID(),
    title: 'Evidence page'
  });

  await sources.replaceSource({
    id: source.id,
    expectedRevision: 1,
    name: source.name,
    bytes: bytes('Replacement')
  });
  await settleSourceIngestion(app);
  const history = await retirement.previewHistory({ sourceId: source.id, keepLatest: 1 });

  expect(history.blockedSnapshotIds).toStrictEqual([original.snapshotId]);
  expect(history.candidates).toMatchObject([{ snapshotId: original.snapshotId }]);
  expect((await retirement.previewDeletion({ id: source.id })).blockedBy).toStrictEqual([
    'exact_inputs'
  ]);
  await expect(retirement.retireHistory(history)).rejects.toMatchObject({
    kind: 'invalid_input'
  });
  await expect(retirement.delete({ id: source.id })).rejects.toMatchObject({
    kind: 'invalid_input'
  });

  expect(await sources.extraction(input)).toStrictEqual(original);
  expect((await sources.exportRevision(input)).bytes).toStrictEqual(captured);
  expect((await app.client.pages.get({ id: page.id })).version?.id).toBe(page.version?.id);
  expect(await sourceEventCount(app, 'SourceHistoryPruned', source.id)).toBe(0);
  expect(await sourceEventCount(app, 'SourceDeleted', source.id)).toBe(0);
});

test('deletes a source with its revisions after previewing what goes', async () => {
  await using app = await createTestApp();
  const sources = app.get(SourcesService);
  const retirement = app.get(SourceRetirementService);
  const source = await sources.create({ name: 'a.txt', bytes: bytes('One'), projectId: null });

  await settleSourceIngestion(app);
  expect(await retirement.previewDeletion({ id: source.id })).toMatchObject({
    name: 'a.txt',
    revisionCount: 1n,
    extractionCount: 1n,
    blockedBy: []
  });
  expect(await retirement.delete({ id: source.id })).toBe(true);
  expect(await retirement.delete({ id: source.id })).toBe(false);
  expect(await sources.find({ id: source.id })).toBeNull();
  expect(await sourceEventCount(app, 'SourceDeleted', source.id)).toBe(1);
});

test('an authored page with a managed image retains its source', async () => {
  await using app = await createTestApp();
  const { sources, pages } = app.client;
  const source = await sources.create({
    name: 'illustration.png',
    bytes: Uint8Array.fromBase64(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR8sAAAAASUVORK5CYII='
    ),
    projectId: null
  });
  const input = { id: source.id };

  await expect(sources.previewDeletion(input)).resolves.toMatchObject({ blockedBy: [] });
  await pages.create({
    createKey: crypto.randomUUID(),
    title: 'Cell illustration',
    inputs: [],
    citations: [],
    document: {
      blocks: [createBlock({ type: 'image', sourceId: source.id, revision: 1, alt: 'Cell' })],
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
    }
  });

  await expect(sources.previewDeletion(input)).resolves.toMatchObject({
    blockedBy: ['image_assets']
  });
  await expect(sources.delete(input)).rejects.toMatchObject({ kind: 'invalid_input' });
});
