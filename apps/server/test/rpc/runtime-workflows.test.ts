/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises workflow execution listing, bounded public status, and persisted         │
 * │ cancellation while workers stop and restart. It also checks invalid cursors and that     │
 * │ payloads and owner tokens stay private.                                                  │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: native workflow RPC exposes bounded status and persists cancellation while    │
 * │   the worker is stopped; workflow status distinguishes terminal failures and paginates   │
 * │   without exposing checkpoints.                                                          │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the rpc fixture with real SQLite and application resources; fixture cleanup closes  │
 * │ owned resources.                                                                         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect, Option } from 'effect';

const isSourceIngestion = (item: { workflow: string }) => item.workflow === 'source-ingestion/v1';

const isCancelledSource = (item: { workflow: string; status: string }) =>
  isSourceIngestion(item) && item.status === 'cancelled';

const isCompleted = (item: { status: string }) => item.status === 'completed';

test.server.stable(
  'native workflow RPC exposes bounded status and persists cancellation while the worker is stopped',
  { timeout: 10000 },
  async ({ rpc, expect, observeUntil, snapshotValues, assert: assertions }) => {
    const assert: test.Assert = assertions;

    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;

        expect((yield* client['workflows.executions']({ limit: 10 })).items).toStrictEqual([]);
        const source = yield* client['sources.createSource']({
          name: 'waiting.png',
          bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
          projectId: null
        });
        const processing = yield* client['sources.sourceProcessing']({ id: source.id });

        yield* client['system.startWorkers']({});

        // The source reaches its durable configuration wait.
        const { items } = yield* observeUntil(
          snapshotValues(
            client['workflows.executions.live']({
              limit: 10,
              correlationId: processing.requestId!
            })
          ),
          (page) => page.items.find(isSourceIngestion)?.status === 'suspended'
        );
        const execution = items.find(isSourceIngestion);

        assert.ok(execution?.status === 'suspended');
        assert.ok(execution.canCancel === true);
        assert.ok(execution.outcome === null);
        expect((yield* client['workflows.execution']({ id: execution.id })).id).toStrictEqual(
          execution.id
        );
        yield* client['system.stopWorkers']({});
        const cancelled = yield* client['workflows.cancelExecution']({
          id: execution.id,
          mode: 'unsafe'
        });

        assert.ok(['cancelling', 'cancelled'].includes(cancelled.status));
        assert.ok(cancelled.canCancel === false);
        const repeated = yield* client['workflows.cancelExecution']({
          id: execution.id,
          mode: 'safe'
        });

        assert.ok(['cancelling', 'cancelled'].includes(repeated.status));
        assert.ok('payload' in repeated === false);
        assert.ok('ownerToken' in repeated === false);

        for (const createdAtMs of [-1n, 9223372036854775808n])
          assert.ok(
            (yield* Effect.exit(
              client['workflows.executions']({
                limit: 1,
                before: { id: execution.id, createdAtMs }
              })
            ))._tag === 'Failure'
          );
      })
    );
    await rpc.reopen();
    await rpc.app.workers.start();
    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;

        // The cancelled workflow is recovered after reopening.
        const page = yield* observeUntil(
          snapshotValues(client['workflows.executions.live']({ limit: 10 })),
          (value) => value.items.some(isCancelledSource)
        );
        const execution = page.items.find(isSourceIngestion);

        assert.ok(execution?.status === 'cancelled');
        assert.ok(
          (yield* client['sources.sourceProcessing']({
            id: (yield* client['sources.sources']({ limit: 1 })).items[0]!.id
          })).documentId === null
        );
        assert.ok(Option.isSome(yield* client['workflows.findExecution']({ id: execution.id })));
        assert.ok(page.next === null);
      })
    );
  }
);

test.server.stable(
  'workflow status distinguishes terminal failures and paginates without exposing checkpoints',
  { timeout: 10000 },
  async ({ rpc, observeUntil, snapshotValues, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    await rpc.app.workers.start();
    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;

        yield* client['sources.createSource']({
          name: 'ready.txt',
          bytes: new TextEncoder().encode('Ready'),
          projectId: null
        });
        yield* client['sources.createSource']({
          name: 'unsupported.wav',
          bytes: new TextEncoder().encode('RIFF0000WAVE'),
          projectId: null
        });

        // Both source workflows reach terminal states.
        const page = yield* observeUntil(
          snapshotValues(client['workflows.executions.live']({ limit: 100 })),
          (value) =>
            value.items.filter(isSourceIngestion).length === 2 && value.items.every(isCompleted)
        );
        const ingestions = page.items.filter(isSourceIngestion);

        expect(
          ingestions
            .map((execution) => execution.outcome)
            .sort((a, b) => (a ?? '').localeCompare(b ?? ''))
        ).toStrictEqual(['failure', 'success']);
        assert.ok(
          ingestions.find((execution) => execution.outcome === 'failure')?.failureKind ===
            'unsupported'
        );
        assert.ok(page.items.every((execution) => !execution.canCancel));
        const first = yield* client['workflows.executions']({ limit: 1 });

        assert.ok(first.next);
        const second = yield* client['workflows.executions']({
          limit: 1,
          before: first.next
        });

        assert.strictEqual(second.items.length, 1);
        assert.notStrictEqual(first.items[0]?.id, second.items[0]?.id);
        const seen = [first.items[0]!.id, second.items[0]!.id];
        let cursor = second.next;

        while (cursor !== null) {
          const next = yield* client['workflows.executions']({ limit: 1, before: cursor });

          seen.push(...next.items.map((execution) => execution.id));
          cursor = next.next;
        }

        assert.strictEqual(new Set(seen).size, seen.length);
        assert.ok(ingestions.every((execution) => seen.includes(execution.id)));
        const target = ingestions[0]!;

        expect(
          yield* client['workflows.cancelExecution']({ id: target.id, mode: 'unsafe' })
        ).toStrictEqual(target);
        expect(Object.keys(target).sort()).toStrictEqual(
          [
            'id',
            'workflow',
            'correlationId',
            'status',
            'outcome',
            'failureKind',
            'configurationWaitReason',
            'canCancel',
            'createdAtMs',
            'updatedAtMs'
          ].sort()
        );
        assert.ok(
          (yield* Effect.exit(client['workflows.executions']({ limit: 0 })))._tag === 'Failure'
        );
      })
    );
  }
);

test.server.stable(
  'unsafe workflow cancellation aborts an active real HTTP fetch',
  { timeout: 10000 },
  async ({ rpc, withinTestDeadline, onTestFinished, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const requested = Promise.withResolvers<void>();
    const closed = Promise.withResolvers<void>();
    const peer = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(request) {
        request.signal.addEventListener('abort', () => closed.resolve(), { once: true });
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('<html><body>pending'));
            requested.resolve();
          },
          cancel() {
            closed.resolve();
          }
        });

        return new Response(stream, { headers: { 'content-type': 'text/html' } });
      }
    });

    onTestFinished(() => peer.stop(true));
    await rpc.app.workers.start();
    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const source = yield* client['sources.addLink']({
          url: `http://127.0.0.1:${peer.port}`,
          projectId: null
        });
        const processing = yield* client['sources.sourceProcessing']({ id: source.id });

        yield* Effect.promise(() => requested.promise);
        const execution = (yield* client['workflows.executions']({
          limit: 10,
          correlationId: processing.requestId!
        })).items.find(isSourceIngestion);

        assert.ok(execution);
        const result = yield* client['workflows.cancelExecution']({
          id: execution.id,
          mode: 'unsafe'
        });

        assert.ok(['cancelled', 'cancelling'].includes(result.status));
        yield* Effect.promise(() => withinTestDeadline(closed.promise));
        assert.ok(
          (yield* client['sources.sourceProcessing']({ id: source.id })).documentId === null
        );
      })
    );
  }
);
