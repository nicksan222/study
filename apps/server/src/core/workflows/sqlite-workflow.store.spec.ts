import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { WorkflowStorage } from '@nestjs/workflows';
import { workflowStoreContract } from '@nestjs/workflows/testing';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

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
