import { sourceIngestionWorkflow } from '@study/server/api';
import type { SourceId, WorkflowEventType } from '@study/server/api';

import { DatabaseService } from '../../src/core/database/database.service.ts';
import { sql } from '../../src/core/database/index.ts';
import { OutboxDispatcher } from '../../src/core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../../src/core/workflows/workflow-control.service.ts';
import type { TestApp } from './create-test-app.ts';

/** Dispatches source captures and returns the persisted ingestion outcomes. */
export async function settleSourceIngestion(app: TestApp) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: sourceIngestionWorkflow });

  return Promise.allSettled(runs.map((run) => control.result(run.id)));
}

export async function sourceEventCount(
  app: TestApp,
  type: WorkflowEventType,
  sourceId: SourceId
): Promise<number> {
  return app.get(DatabaseService).read(async (tx) =>
    Number(
      (await tx.orm.get<{ count: bigint }>(sql`SELECT count(*) AS count FROM workflow_events
        WHERE type = ${type} AND CAST(json_extract(payload, '$.sourceId') AS TEXT) = ${String(sourceId)}`))!
        .count
    )
  );
}
