import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Workflow, WorkflowWorker } from '@nestjs/workflows';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { workflow_instances } from '#core/database/index';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../test/testing/workflow-testing.module.ts';
import { executionIdSchema } from './entities/execution.entity.ts';
import { WorkflowsController } from './workflows.controller.ts';
import { WorkflowsModule } from './workflows.module.ts';

@Workflow('testing.public-cancel')
class PendingWorkflow {
  run(): Promise<string> {
    return Promise.resolve('finished');
  }
}

describe('WorkflowsController', () => {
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
    await expect(controller.cancelExecution({ id: unsafe, mode: 'unsafe' })).resolves.toMatchObject(
      {
        status: 'cancelling',
        canCancel: false
      }
    );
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
});

describe('WorkflowsController over oRPC', () => {
  let app: TestApp;

  afterEach(() => app?.close());

  const id = (value: string) => executionIdSchema.parse(value);

  test('procedures expose typed execution views and errors over RPC', async () => {
    app = await createTestApp();
    app.get(DatabaseService).transaction(['workflows'], (tx) =>
      tx.orm
        .insert(workflow_instances)
        .values({
          id: 'done',
          workflow: 'materials.generation',
          version: 1,
          status: 'completed',
          signal_cursor: 0,
          created_at: 5,
          updated_at: 5,
          input: JSON.stringify({ event: { correlationId: 'request', eventId: 'request/1' } })
        })
        .run()
    );
    const { client } = app;

    expect((await client.workflows.execution({ id: id('done') })).correlationId).toBe('request');
    expect((await client.workflows.executions({ limit: 5 })).items).toHaveLength(1);
    expect(await client.workflows.agentProgress({ executionId: id('done') })).toStrictEqual([]);
    await expect(
      client.workflows.cancelExecution({ id: id('done'), mode: 'safe' })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    await expect(client.workflows.execution({ id: id('missing') })).rejects.toMatchObject({
      kind: 'not_found'
    });
  });
});
