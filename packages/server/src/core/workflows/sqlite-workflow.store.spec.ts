import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { WorkflowStorage } from '@nestjs/workflows';
import { workflowStoreContract } from '@nestjs/workflows/testing';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { DatabaseService } from '../database/database.service.ts';
import { workflow_signals } from '../database/index.ts';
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

test('a signal another device raised neither shares an id nor reaches this device', async () => {
  const store = module.get(SqliteWorkflowStore);
  const signal = { name: 'ready', key: null, dedupeId: 'once', payload: null, now: 1 };

  await module.get(DatabaseService).transaction(['workflows'], (tx) =>
    tx.orm
      .insert(workflow_signals)
      .values({
        device: 'other',
        id: 7,
        name: 'ready',
        dedupe_id: 'once',
        payload: 'null',
        created_at: 1
      })
      .run()
  );

  const raised = await store.signal(signal);

  expect(raised).toMatchObject({ created: true });
  expect(raised.id).toBeGreaterThan(7);
  await expect(store.signal(signal)).resolves.toMatchObject({ id: raised.id, created: false });
  await expect(
    store.signals({ name: 'ready', key: null, afterId: 0, upToId: Number.MAX_SAFE_INTEGER })
  ).resolves.toEqual([expect.objectContaining({ id: raised.id })]);
});
