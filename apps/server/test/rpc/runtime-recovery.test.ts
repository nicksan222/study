/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Makes a workflow dispatcher tick fail through a temporary SQLite trigger, then     │
 * │ removes the failure and wakes the worker. The persisted source request must recover      │
 * │ without restarting the application.                                                      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: a failed dispatcher tick recovers without restarting the application.         │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the rpc fixture with real SQLite and application resources; fixture cleanup closes  │
 * │ owned resources.                                                                         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { sql } from '@study/db';
import { test } from '@study/testing';

// Loaded at collection, so the 5 s budget covers the application rather than module loading.
import '#server/runtime/index';

test.server.stable(
  'a failed dispatcher tick recovers without restarting the application',
  { timeout: 5000 },
  async ({ rpc, observeUntil, snapshotValues, withinTestDeadline, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { app, client } = rpc;
    const { store } = app;
    const transaction = store.transaction.bind(store);
    const failedTick = Promise.withResolvers<void>();

    // The dispatcher admits work in a store transaction; its failure is the tick failing.
    store.transaction = (changes, work) => {
      try {
        return transaction(changes, work);
      } catch (error) {
        failedTick.resolve();

        throw error;
      }
    };
    store.db.orm.run(
      sql`CREATE TRIGGER fail_dispatch BEFORE INSERT ON workflow_executions BEGIN SELECT RAISE(ABORT, 'temporarily unavailable'); END`
    );
    const source = await rpc.runPromise(
      client['sources.createSource']({
        name: 'notes.txt',
        bytes: new TextEncoder().encode('Durable input'),
        projectId: null
      })
    );

    await app.workers.start();
    await withinTestDeadline(failedTick.promise);
    store.transaction = transaction;
    store.db.orm.run(sql`DROP TRIGGER fail_dispatch`);
    app.workers.wake();

    await rpc.runPromise(
      observeUntil(
        snapshotValues(client['sources.sourceProcessing.live']({ id: source.id })),
        (value) => value.documentId !== null
      )
    );
    assert.ok(app.workers.started);
  }
);
