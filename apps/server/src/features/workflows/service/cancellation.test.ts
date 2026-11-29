/** @file Verifies persisted cancellation through the native application runtime. */

import { workflow_executions, workflow_retired_executions } from '@study/db';
import { test } from '@study/testing';

import {
  cancelCorrelatedExecutions,
  interruptRetiredExecutions
} from '#server/features/workflows/index';

test.server.stable(
  'persists safe cancellation for matching active runs and interrupts retired runs',
  async ({ rpc, expect }) => {
    const { store, nativeRuntime } = rpc.app;
    const workflow = 'source-ingestion/v1';
    const correlationId = 'request-to-cancel';
    const payload = JSON.stringify({ event: { correlationId } });

    store.db.orm
      .insert(workflow_executions)
      .values([
        {
          execution_id: 'matching',
          workflow_tag: workflow,
          version: 1,
          payload,
          status: 'suspended',
          created_at: 1n,
          updated_at: 1n
        },
        {
          execution_id: 'other-workflow',
          workflow_tag: 'source-correction/v1',
          version: 1,
          payload,
          status: 'running',
          created_at: 1n,
          updated_at: 1n
        },
        {
          execution_id: 'completed',
          workflow_tag: workflow,
          version: 1,
          payload,
          status: 'completed',
          created_at: 1n,
          updated_at: 1n
        }
      ])
      .run();

    await nativeRuntime.runPromise(cancelCorrelatedExecutions(correlationId, workflow));

    const { items } = await rpc.runPromise(
      rpc.client['workflows.executions']({ correlationId, limit: 10 })
    );

    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'matching', status: 'cancelling', canCancel: false }),
        expect.objectContaining({ id: 'other-workflow', status: 'running', canCancel: true }),
        expect.objectContaining({ id: 'completed', status: 'completed', canCancel: false })
      ])
    );

    const modes = () =>
      Object.fromEntries(
        store.db.orm
          .select({
            id: workflow_executions.execution_id,
            mode: workflow_executions.cancellation_mode
          })
          .from(workflow_executions)
          .all()
          .map(({ id, mode }) => [id, mode])
      );

    expect(modes()).toEqual({ matching: 'safe', 'other-workflow': null, completed: null });
    store.db.orm
      .insert(workflow_retired_executions)
      .values({ execution_id: 'matching', correlation_id: correlationId })
      .run();
    await nativeRuntime.runPromise(interruptRetiredExecutions(['missing-execution', 'matching']));
    expect(modes()).toEqual({ matching: 'unsafe', 'other-workflow': null, completed: null });
  }
);
