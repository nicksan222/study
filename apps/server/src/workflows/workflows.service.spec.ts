import { executionIdSchema } from '@study/contracts';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { workflow_instances } from '../core/database/index.ts';
import { WorkflowsService } from './workflows.service.ts';

type Run = typeof workflow_instances.$inferInsert;

const apps: TestApp[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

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
  const app = await createTestApp();
  const database = app.get(DatabaseService);

  apps.push(app);
  database.transaction(['workflows'], (tx) => {
    for (const row of rows) tx.orm.insert(workflow_instances).values(row).run();
  });

  return {
    app,
    workflows: app.get(WorkflowsService),
    read: <T>(work: (tx: Parameters<Parameters<DatabaseService['read']>[0]>[0]) => T) =>
      database.read(work)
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
    const page = workflows.executions({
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
    const first = workflows.executions({ limit: 2 });
    const rest = workflows.executions({ limit: 10, before: first.next! });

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
    const view = (value: string) => {
      const { status, outcome, failureKind, configurationWaitReason, canCancel } =
        workflows.execution(id(value));

      return { status, outcome, failureKind, configurationWaitReason, canCancel };
    };

    expect(view('queued')).toStrictEqual({
      status: 'queued',
      outcome: null,
      failureKind: null,
      configurationWaitReason: null,
      canCancel: true
    });
    expect(view('done')).toStrictEqual({
      status: 'completed',
      outcome: 'success',
      failureKind: null,
      configurationWaitReason: null,
      canCancel: false
    });
    expect(view('failed')).toMatchObject({ outcome: 'failure', failureKind: 'internal' });
    expect(view('refused')).toMatchObject({ outcome: 'failure', failureKind: 'auth' });
    expect(view('waiting')).toMatchObject({
      status: 'suspended',
      configurationWaitReason: 'auth',
      canCancel: true
    });
    expect(view('staged').configurationWaitReason).toBeNull();
    expect(view('stopping')).toMatchObject({ status: 'cancelling', canCancel: false });
    expect(() => workflows.execution(id('missing'))).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
  });

  test('an attempt is terminal once all of its runs have finished', async () => {
    const { workflows, read } = await open([
      run('a', { input: event('operation', 'operation/1') }),
      run('b', { input: event('operation', 'operation/1'), status: 'cancelled' }),
      run('c', { input: event('operation', 'operation/2') }),
      run('d', { input: event('operation', 'operation/2'), status: 'suspended' })
    ]);

    expect(read((tx) => workflows.attemptTerminal(tx, 'operation', 1))).toBe(true);
    expect(read((tx) => workflows.attemptTerminal(tx, 'operation', 2))).toBe(false);
    expect(read((tx) => workflows.attemptTerminal(tx, 'operation', 3))).toBe(false);
    expect(ids(read((tx) => workflows.correlatedExecutions(tx, 'operation')))).toStrictEqual([
      'd',
      'c',
      'b',
      'a'
    ]);
  });

  test('procedures are served over RPC', async () => {
    const {
      app: { client },
      workflows
    } = await open([run('done', { input: event('request') })]);

    expect((await client.workflows.execution({ id: id('done') })).correlationId).toBe('request');
    expect((await client.workflows.executions({ limit: 5 })).items).toHaveLength(1);
    expect(await client.workflows.agentProgress({ executionId: id('done') })).toStrictEqual([]);
    await expect(
      client.workflows.cancelExecution({ id: id('done'), mode: 'safe' })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    await expect(client.workflows.execution({ id: id('missing') })).rejects.toMatchObject({
      kind: 'not_found'
    });
    await expect(
      workflows.interruptRetiredExecutions(['done', 'missing'])
    ).resolves.toBeUndefined();
  });
});
