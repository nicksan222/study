import { Test } from '@nestjs/testing';
import { WorkflowClient } from '@nestjs/workflows';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { AgentRunner } from '../../core/ai/agent-runner.service.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { eq, workflowEvents } from '../../core/database/index.ts';
import { OutboxDispatcher } from '../../core/outbox/outbox-dispatcher.service.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import { SourceConversionService } from '../source-conversion.service.ts';
import { SourcesRepository } from '../sources.repository.ts';
import { SourcesService } from '../sources.service.ts';
import { SourceIngestionWorkflow } from './source-ingestion.workflow.ts';

test('fences a superseded request and only publishes the current revision', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(), WorkflowTestingModule.forRoot({ retry: false })],
    providers: [
      SourceIngestionWorkflow,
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

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const sources = module.get(SourcesService);
    const workflows = module.get(WorkflowClient);
    const encode = (value: string) => new TextEncoder().encode(value);
    const source = sources.create({
      name: 'cells.txt',
      bytes: encode('Old capture'),
      projectId: null
    });
    const replaced = sources.replaceSource({
      id: source.id,
      name: source.name,
      bytes: encode('Revised capture'),
      expectedRevision: 1
    });
    const events = database
      .read((tx) =>
        tx.orm
          .select()
          .from(workflowEvents)
          .where(eq(workflowEvents.type, 'SourceProcessingRequested'))
          .all()
      )
      .map(({ payload }) => JSON.parse(payload));
    const current = events.find((event) => event.requestId === replaced.requestId);
    const stale = events.find((event) => event.requestId !== replaced.requestId);

    await expect(
      workflows.startAndWait(SourceIngestionWorkflow, { event: stale })
    ).rejects.toMatchObject({
      status: 'failed',
      cause: { message: 'Source processing is stale' }
    });
    expect(sources.currentExtraction({ id: source.id })).toBeNull();

    const output = await workflows.startAndWait(SourceIngestionWorkflow, { event: current });
    const extraction = sources.currentExtraction({ id: source.id })!;

    expect(output).toBe(String(extraction.snapshotId));
    expect(extraction).toMatchObject({
      revision: 2n,
      document: { blocks: [{ text: 'Revised capture' }] }
    });
    expect(
      database.read((tx) =>
        tx.orm
          .select()
          .from(workflowEvents)
          .where(eq(workflowEvents.type, 'SourceProcessingFailed'))
          .all()
      )
    ).toHaveLength(0);
  } finally {
    await module.close();
  }
});
