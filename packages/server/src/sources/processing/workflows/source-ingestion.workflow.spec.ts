import { Test } from '@nestjs/testing';
import { WorkflowClient } from '@nestjs/workflows';
import { createTestApp } from '@study/server/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { AgentRunner } from '#core/ai';
import { DatabaseService } from '#core/database/database.service';
import { eq, workflowEvents } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';

import { AiOwnersTestingModule } from '../../../../test/testing/ai-owners-testing.module.ts';
import { DatabaseTestingModule } from '../../../../test/testing/database-testing.module.ts';
import {
  settleSourceIngestion,
  sourceEventCount
} from '../../../../test/testing/source-workflows.ts';
import { WorkflowTestingModule } from '../../../../test/testing/workflow-testing.module.ts';
import { SettingsService } from '../../../settings/settings.service.ts';
import { SourceConversionService } from '../../source-conversion.service.ts';
import { SourcesRepository } from '../../sources.repository.ts';
import { SourcesService } from '../../sources.service.ts';
import { SourcePublicationService } from '../source-publication.service.ts';
import { SourceIngestionWorkflow } from './source-ingestion.workflow.ts';

const bytes = (value: string) => new TextEncoder().encode(value);

test('fences a superseded request and only publishes the current revision', async () => {
  const module = await Test.createTestingModule({
    imports: [
      AiOwnersTestingModule,
      DatabaseTestingModule.forRoot(),
      WorkflowTestingModule.forRoot({ retry: false })
    ],
    providers: [
      SourceIngestionWorkflow,
      SourcePublicationService,
      SourcesService,
      SourcesRepository,
      SourceConversionService,
      {
        provide: AgentRunner,
        useValue: {
          run: () => {
            throw new Error('Local text must not invoke a model');
          }
        }
      },
      {
        provide: SettingsService,
        useValue: {
          textConversionStrategy: () => {
            throw new Error('Local text must not select a model');
          }
        }
      }
    ]
  })
    .overrideProvider(OutboxDispatcher)
    .useValue({})
    .compile();

  onTestFinished(() => module.close());
  await module.init();
  const database = module.get(DatabaseService);
  const sources = module.get(SourcesService);
  const workflows = module.get(WorkflowClient);
  const source = await sources.create({
    name: 'cells.txt',
    bytes: bytes('Old capture'),
    projectId: null
  });
  const replaced = await sources.replaceSource({
    id: source.id,
    name: source.name,
    bytes: bytes('Revised capture'),
    expectedRevision: 1
  });
  const events = (
    await database.read((tx) =>
      tx.orm
        .select()
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'SourceProcessingRequested'))
        .all()
    )
  ).map(({ payload }) => JSON.parse(payload));
  const current = events.find((event) => event.requestId === replaced.requestId);
  const stale = events.find((event) => event.requestId !== replaced.requestId);

  await expect(
    workflows.startAndWait(SourceIngestionWorkflow, { event: stale })
  ).rejects.toMatchObject({
    status: 'failed',
    cause: { message: 'Source processing is stale' }
  });
  expect(await sources.currentExtraction({ id: source.id })).toBeNull();

  const output = await workflows.startAndWait(SourceIngestionWorkflow, { event: current });
  const extraction = (await sources.currentExtraction({ id: source.id }))!;

  expect(output).toBe(String(extraction.snapshotId));
  expect(extraction).toMatchObject({
    revision: 2n,
    document: { blocks: [{ text: 'Revised capture' }] }
  });
  expect(
    await database.read((tx) =>
      tx.orm
        .select()
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'SourceProcessingFailed'))
        .all()
    )
  ).toHaveLength(0);
});

test('empty content fails once and keeps the original bytes', async () => {
  await using app = await createTestApp();
  const sources = app.get(SourcesService);
  const created = [
    await sources.create({ name: 'blank.txt', bytes: bytes(' \n\t'), projectId: null }),
    await sources.create({ name: 'empty.html', bytes: bytes('<main></main>'), projectId: null })
  ];
  const runs = await settleSourceIngestion(app);

  expect(runs.map((run) => run.status)).toStrictEqual(['rejected', 'rejected']);

  for (const run of runs)
    expect(run.status === 'rejected' && String(run.reason)).toContain(
      'Source extraction contains no readable content'
    );

  for (const source of created) {
    expect(await sourceEventCount(app, 'SourceProcessingFailed', source.id)).toBe(1);
    expect(await sources.currentExtraction({ id: source.id })).toBeNull();
    expect((await sources.sourceExport({ id: source.id })).bytes.byteLength).toBe(
      Number(source.sizeBytes)
    );
  }
});

test('unsupported audio keeps the original recording and emits one failure notice', async () => {
  await using app = await createTestApp();
  const sources = app.get(SourcesService);
  const recording = bytes('RIFF0000WAVE');
  const source = await sources.create({ name: 'lecture.wav', bytes: recording, projectId: null });

  expect(source.kind).toBe('audio');
  expect(await settleSourceIngestion(app)).toMatchObject([{ status: 'rejected' }]);
  expect(await sources.currentExtraction({ id: source.id })).toBeNull();
  expect((await sources.sourceExport({ id: source.id })).bytes).toStrictEqual(recording);
  expect(await sourceEventCount(app, 'SourceProcessingFailed', source.id)).toBe(1);
  expect(await sourceEventCount(app, 'SourceIndexed', source.id)).toBe(0);
});

test('links are fetched once and decoded from the fetched page', async () => {
  await using app = await createTestApp();
  const sources = app.get(SourcesService);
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
  const source = await sources.addLink({ url, projectId: null });

  expect(source).toMatchObject({ kind: 'link', origin: 'web', uri: url });
  const [run] = await settleSourceIngestion(app);

  expect(run?.status).toBe('fulfilled');
  expect(requests).toBe(1);
  expect(
    (await sources.currentExtraction({ id: source.id }))?.document.blocks.map((block) => block.text)
  ).toStrictEqual(['Page', 'Text']);
});
