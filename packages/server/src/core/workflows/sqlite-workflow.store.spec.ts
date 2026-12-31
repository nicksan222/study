import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { WorkflowStorage } from '@nestjs/workflows';
import { workflowStoreContract } from '@nestjs/workflows/testing';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database';
import { workflow_instances } from '#schema';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { SqliteWorkflowStore } from './sqlite-workflow.store.ts';
import { WorkflowSchedulesRepository } from './workflow-schedules.repository.ts';

let module: TestingModule;

beforeEach(async () => {
  module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [
      SqliteWorkflowStore,
      WorkflowSchedulesRepository,
      { provide: WorkflowStorage, useFactory: () => new WorkflowStorage() }
    ]
  }).compile();
  await module.init();
});

afterEach(async () => {
  await module.close();
});

const cases = workflowStoreContract(() => module.get(SqliteWorkflowStore)).filter(({ name }) =>
  name.startsWith('purge()')
);

test.each(cases)('$name', async ({ run }) => {
  await expect(run()).resolves.toBeUndefined();
});

test('runs created in the same moment start in the order they were created', async () => {
  const ids = ['b', 'c', 'a'];

  await module.get(DatabaseService).transaction([], (tx) =>
    tx
      .insert(workflow_instances)
      .values(
        ids.map((id) => ({
          id,
          workflow: 'testing.order',
          version: 1,
          status: 'pending' as const,
          wake_at: 0,
          signal_cursor: 0,
          created_at: 0,
          updated_at: 0
        }))
      )
      .run()
  );

  const claimed = await module.get(SqliteWorkflowStore).claim({
    owner: 'worker',
    token: 'token',
    now: 1,
    leaseUntil: 2,
    limit: 2,
    workflows: [{ name: 'testing.order', version: 1 }]
  });

  expect(claimed.instances.map(({ id }) => id)).toEqual(['b', 'c']);
});
