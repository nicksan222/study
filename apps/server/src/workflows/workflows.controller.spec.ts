import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Workflow, WorkflowWorker } from '@nestjs/workflows';
import { executionIdSchema } from '@study/contracts';
import { afterEach, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../test/testing/workflow-testing.module.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { WorkflowsController } from './workflows.controller.ts';
import { WorkflowsModule } from './workflows.module.ts';

@Workflow('testing.public-cancel')
class PendingWorkflow {
  run(): Promise<string> {
    return Promise.resolve('finished');
  }
}

let module: TestingModule;

afterEach(() => module?.close());

test('safe and unsafe cancellation persist the corresponding native workflow requests', async () => {
  module = await Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(),
      WorkflowTestingModule.forRoot({ worker: false }),
      WorkflowsModule
    ],
    providers: [PendingWorkflow]
  }).compile();
  await module.init();
  const control = module.get(WorkflowControlService);
  const controller = module.get(WorkflowsController);
  const safe = executionIdSchema.parse('cooperative');
  const unsafe = executionIdSchema.parse('terminate');

  for (const id of [safe, unsafe]) await control.start(PendingWorkflow, undefined, { id });

  await expect(controller.cancelExecution({ id: safe, mode: 'safe' })).resolves.toMatchObject({
    status: 'cancelling',
    canCancel: false
  });
  await expect(controller.cancelExecution({ id: unsafe, mode: 'unsafe' })).resolves.toMatchObject({
    status: 'cancelling',
    canCancel: false
  });
  expect(await control.status(safe)).toMatchObject({
    cancelRequested: true,
    terminateRequested: false
  });
  expect(await control.status(unsafe)).toMatchObject({
    cancelRequested: true,
    terminateRequested: true
  });

  await module.get(WorkflowWorker).drain();
  expect(controller.execution({ id: safe })).toMatchObject({ status: 'cancelled' });
  expect(controller.execution({ id: unsafe })).toMatchObject({ status: 'cancelled' });
});
