import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { workflow_instances } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../test/testing/workflow-testing.module.ts';
import { executionIdSchema } from './entities/execution.entity.ts';
import { WorkflowsModule } from './workflows.module.ts';
import { WorkflowsService } from './workflows.service.ts';

type Run = typeof workflow_instances.$inferInsert;

let module: TestingModule;

afterEach(() => module?.close());

function run(id: string, row: Partial<Run> = {}): Run {
  return {
    id,
    workflow: 'materials.generation',
    version: 1,
    status: 'completed',
    signal_cursor: 0,
    created_at: 5,
    updated_at: 5,
    ...row
  };
}

function event(correlationId: string, eventId = `${correlationId}/1`) {
  return JSON.stringify({ event: { correlationId, eventId } });
}

async function open(rows: readonly Run[]) {
  module = await Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(),
      WorkflowTestingModule.forRoot({ worker: false }),
      WorkflowsModule
    ]
  }).compile();
  await module.init();
  const database = module.get(DatabaseService);

  await database.transaction(['workflows'], async (tx) => {
    for (const row of rows) await tx.orm.insert(workflow_instances).values(row).run();
  });

  return {
    workflows: module.get(WorkflowsService),
    database
  };
}

const id = (value: string) => executionIdSchema.parse(value);

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

describe('WorkflowsService', () => {
  test('filters find a correlated run behind newer unrelated runs in one bounded read', async () => {
    const { workflows } = await open(
      Array.from({ length: 202 }, (_, index) =>
        run(String(index), {
          workflow: index < 2 ? 'sources.correction' : 'notes.attachment-wake',
          input: event(index === 1 ? 'other-request' : 'source-request'),
          status: 'cancelled',
          created_at: index,
          updated_at: index
        })
      )
    );
    const page = await workflows.executions({
      correlationId: 'source-request',
      workflows: ['sources.ingestion', 'sources.correction'],
      limit: 1
    });

    expect(page).toMatchObject({
      items: [
        {
          id: '0',
          workflow: 'sources.correction',
          correlationId: 'source-request',
          status: 'cancelled',
          outcome: 'failure',
          failureKind: 'cancelled',
          canCancel: false
        }
      ],
      next: null
    });
  });

  test('runs admitted in the same millisecond list and page newest admission first', async () => {
    const { workflows } = await open(['c4', 'a1', 'f9', 'b2', 'e7'].map((value) => run(value)));
    const first = await workflows.executions({ limit: 2 });
    const rest = await workflows.executions({ limit: 10, before: first.next! });

    expect(ids(first.items)).toStrictEqual(['e7', 'b2']);
    expect(ids(rest.items)).toStrictEqual(['f9', 'a1', 'c4']);
    expect(rest.next).toBeNull();
  });

  test('reports status, outcome and the configuration a suspended run waits for', async () => {
    const { workflows } = await open([
      run('queued', { status: 'pending' }),
      run('done'),
      run('failed', { status: 'failed' }),
      run('refused', {
        status: 'failed',
        error: JSON.stringify({ name: 'auth', message: 'Sign in to continue' })
      }),
      run('waiting', { status: 'suspended', custom_status: '"auth"' }),
      run('staged', { status: 'suspended', custom_status: '"drafting"' }),
      run('stopping', { status: 'running', cancel_requested: 1 })
    ]);
    const view = async (value: string) => {
      const { status, outcome, failureKind, configurationWaitReason, canCancel } =
        await workflows.execution(id(value));

      return { status, outcome, failureKind, configurationWaitReason, canCancel };
    };

    expect(await view('queued')).toStrictEqual({
      status: 'queued',
      outcome: null,
      failureKind: null,
      configurationWaitReason: null,
      canCancel: true
    });
    expect(await view('done')).toStrictEqual({
      status: 'completed',
      outcome: 'success',
      failureKind: null,
      configurationWaitReason: null,
      canCancel: false
    });
    expect(await view('failed')).toMatchObject({ outcome: 'failure', failureKind: 'internal' });
    expect(await view('refused')).toMatchObject({ outcome: 'failure', failureKind: 'auth' });
    expect(await view('waiting')).toMatchObject({
      status: 'suspended',
      configurationWaitReason: 'auth',
      canCancel: true
    });
    expect((await view('staged')).configurationWaitReason).toBeNull();
    expect(await view('stopping')).toMatchObject({ status: 'cancelling', canCancel: false });
    await expect(workflows.execution(id('missing'))).rejects.toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
  });

  test('lists correlated executions across attempts in newest admission order', async () => {
    const { workflows, database } = await open([
      run('a', { input: event('operation', 'operation/1') }),
      run('b', { input: event('operation', 'operation/1'), status: 'cancelled' }),
      run('c', { input: event('operation', 'operation/2') }),
      run('d', { input: event('operation', 'operation/2'), status: 'suspended' })
    ]);

    expect(
      ids(await database.read((tx) => workflows.correlatedExecutions(tx, 'operation')))
    ).toStrictEqual(['d', 'c', 'b', 'a']);
  });

  test('correlated executions continue past a full page in timestamp and admission order', async () => {
    const sameMillisecond = Array.from({ length: 101 }, (_, index) => String(index));
    const input = event('operation');
    const { workflows, database } = await open([
      ...sameMillisecond.map((executionId) => run(executionId, { input })),
      run('earliest', { input, created_at: 4, updated_at: 4 }),
      run('other-attempt', { input: event('operation', 'operation/2') })
    ]);
    const items = await database.read((tx) =>
      workflows.correlatedExecutions(tx, 'operation', 'operation/1')
    );

    expect(ids(items)).toStrictEqual([...sameMillisecond.toReversed(), 'earliest']);
  });

  test('retirement interruption accepts runs that already ended or no longer exist', async () => {
    const { workflows } = await open([run('done')]);

    await expect(
      workflows.interruptRetiredExecutions(['done', 'missing'])
    ).resolves.toBeUndefined();
  });
});
