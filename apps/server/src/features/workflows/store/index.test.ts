import type { ExecutionsInput } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies bounded workflow reads filter before applying pagination limits.          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Finds source outcomes behind unrelated newer workflow executions.                      │
 * │ - Preserves correlation identity when selecting filtered executions.                     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Exercises the private store through public database and typed store services.            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { workflow_executions } from '@study/db';
import { transaction } from '@study/server';
import { test } from '@study/testing';
import { Layer } from 'effect';

import { WorkflowsStore } from './index.ts';

type Execution = typeof workflow_executions.$inferInsert;

/** The execution store over a fresh database seeded with the given execution rows. */
async function openStore(feature: test.server.Context['feature'], rows: readonly Execution[]) {
  const host = await feature(Layer.empty);

  host.context.transaction(['workflows'], (tx) => {
    for (const row of rows) tx.db.orm.insert(workflow_executions).values(row).run();
  });

  return {
    executions: (input: ExecutionsInput) =>
      host.run(transaction((tx) => tx.store(WorkflowsStore).executions(input)))
  };
}

const execution = (execution_id: string, row: Partial<Execution> = {}): Execution => ({
  execution_id,
  workflow_tag: 'material-generation/v1',
  version: 1,
  payload: '{}',
  status: 'running',
  created_at: 5n,
  updated_at: 5n,
  ...row
});

test.server.stable(
  'workflow filters find a source outcome behind unrelated newer wake executions in one bounded read',
  async ({ feature, expect }) => {
    const store = await openStore(
      feature,
      Array.from({ length: 202 }, (_, index) =>
        execution(String(index), {
          workflow_tag: index < 2 ? 'source-correction/v1' : 'conversation-attachment-wake/v1',
          payload: JSON.stringify({
            event: { correlationId: index === 1 ? 'other-request' : 'source-request' }
          }),
          status: 'cancelled',
          created_at: BigInt(index),
          updated_at: BigInt(index)
        })
      )
    );
    const items = await store.executions({
      correlationId: 'source-request',
      workflows: ['source-ingestion/v1', 'source-correction/v1'],
      limit: 1
    });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: '0',
      workflow: 'source-correction/v1',
      correlationId: 'source-request',
      outcome: 'failure',
      failureKind: 'cancelled'
    });
  }
);

test.server.stable(
  'executions admitted in the same millisecond list and page newest admission first',
  async ({ feature, expect }) => {
    // Hashed execution ids carry no time; their order must not decide which run is newer.
    const store = await openStore(
      feature,
      ['c4', 'a1', 'f9', 'b2', 'e7'].map((id) => execution(id))
    );
    const first = await store.executions({ limit: 2 });
    const last = first.at(-1)!;
    const rest = await store.executions({
      limit: 10,
      before: { id: last.id, createdAtMs: last.createdAtMs }
    });

    expect([first, rest].map((page) => page.map((item) => item.id))).toEqual([
      ['e7', 'b2'],
      ['f9', 'a1', 'c4']
    ]);
  }
);
