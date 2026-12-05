import { executionIdSchema } from '@study/contracts';
import { afterEach, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { workflow_instances } from '../core/database/index.ts';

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
