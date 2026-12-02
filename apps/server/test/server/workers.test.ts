/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies source processing and note reply workflows survive application            │
 * │ restarts. Durable event receipts and execution state are checked alongside worker health │
 * │ and search visibility.                                                                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: source workflow survives restart and makes its content discoverable; reply    │
 * │   workflow records a durable sign-in wait across restart.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the rpc fixture with real SQLite and application resources; fixture cleanup closes  │
 * │ owned resources.                                                                         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { sql } from '@study/db';
import { test } from '@study/testing';
import { Effect } from 'effect';

type Rpc = test.server.Context['rpc'];

const rows = (rpc: Rpc, query: ReturnType<typeof sql>) => rpc.app.store.db.orm.all(query).length;

const waitsForConfiguration = (execution: { configurationWaitReason: unknown }) =>
  execution.configurationWaitReason !== null;

test.server.stable(
  'source workflow survives restart and makes its content discoverable',
  { timeout: 15000 },
  async ({ rpc, observeUntil, snapshotValues, expect }) => {
    const source = await rpc.runPromise(
      Effect.gen(function* () {
        const project = yield* rpc.client['projects.createProject']({ name: 'Physics' });

        return yield* rpc.client['sources.createSource']({
          projectId: project.id,
          name: 'gravity.txt',
          bytes: new TextEncoder().encode('Gravity attracts masses.')
        });
      })
    );

    expect(rows(rpc, sql`SELECT * FROM workflow_events`)).toBe(1);
    await rpc.reopen();
    const { client } = rpc;

    await rpc.runPromise(
      Effect.gen(function* () {
        yield* client['system.startWorkers']({});
        expect((yield* client['system.health']({})).workersRunning).toBe(true);
        yield* observeUntil(
          snapshotValues(client['sources.sourceProcessing.live']({ id: source.id })),
          (value) => value.documentId !== null
        );
        const search = yield* client['system.search']({ query: 'gravity', limit: 10 });

        expect(search.hits).toContainEqual(
          expect.objectContaining({
            target: expect.objectContaining({ type: 'source', sourceId: source.id })
          })
        );
        yield* client['system.stopWorkers']({});
        expect((yield* client['system.health']({})).workersRunning).toBe(false);
      })
    );
    expect(rows(rpc, sql`SELECT * FROM workflow_receipts`)).toBeGreaterThan(0);
    expect(
      rows(rpc, sql`SELECT * FROM workflow_executions WHERE status = 'completed'`)
    ).toBeGreaterThan(0);
  }
);

test.server.stable(
  'reply workflow records a durable sign-in wait across restart',
  { timeout: 15000 },
  async ({ rpc, observeUntil, snapshotValues, expect }) => {
    const { client } = rpc;
    const workflows = ['conversation-reply/v1'];

    await rpc.runPromise(
      Effect.gen(function* () {
        const project = yield* client['projects.createProject']({ name: 'Physics' });
        const note = yield* client['notes.createNote']({ project: project.id, title: 'Notes' });

        yield* client['notes.postMessage']({ noteId: note.id, text: 'Explain gravity' });
        const request = yield* client['notes.requestReply']({ noteId: note.id });

        yield* client['system.startWorkers']({});
        yield* observeUntil(
          snapshotValues(client['workflows.executions.live']({ workflows, limit: 10 })),
          (page) => page.items.some(waitsForConfiguration)
        );
        const message = yield* client['notes.message']({ id: request.messageId });

        expect(message.versions.find((version) => version.id === request.versionId)?.status).toBe(
          'pending'
        );
      })
    );
    await rpc.reopen();
    expect(
      (
        await rpc.runPromise(rpc.client['workflows.executions']({ workflows, limit: 10 }))
      ).items.map(waitsForConfiguration)
    ).toStrictEqual([true]);
    expect(await rpc.runPromise(rpc.client['auth.publicAccount']({}))).toBeUndefined();
  }
);
