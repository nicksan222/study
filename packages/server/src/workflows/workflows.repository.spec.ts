import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { workflow_instances } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { WorkflowsRepository } from './workflows.repository.ts';

let module: TestingModule;

afterEach(() => module?.close());

test('filters by workflow and event before applying the cursor and limit', async () => {
  module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [WorkflowsRepository]
  }).compile();
  await module.init();
  const database = module.get(DatabaseService);
  const repository = module.get(WorkflowsRepository);
  const input = (eventId: string) => JSON.stringify({ event: { correlationId: 'job', eventId } });
  const base = {
    workflow: 'sources.correction',
    version: 1,
    status: 'completed',
    signal_cursor: 0,
    created_at: 5,
    updated_at: 5,
    input: input('job/1')
  } as const;

  await database.transaction([], (tx) =>
    tx.orm
      .insert(workflow_instances)
      .values([
        { ...base, id: 'target-old' },
        { ...base, id: 'target-new' },
        { ...base, id: 'different-event', input: input('job/2') },
        { ...base, id: 'different-workflow', workflow: 'sources.ingestion' }
      ])
      .run()
  );
  const filters = {
    workflows: ['sources.correction'],
    correlationId: 'job',
    eventId: 'job/1',
    limit: 1
  };
  const recent = await database.read((tx) => repository.executions(tx, filters));

  expect(recent).toMatchObject([{ id: 'target-new', correlationId: 'job', createdAtMs: 5n }]);
  const { id, createdAtMs } = recent[0]!;
  const previous = await database.read((tx) =>
    repository.executions(tx, { ...filters, before: { id, createdAtMs } })
  );

  expect(previous).toMatchObject([{ id: 'target-old', correlationId: 'job', createdAtMs: 5n }]);
});
