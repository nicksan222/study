import type { executionSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises an HTTP note reply with a source still downloading. It verifies          │
 * │ the registered attachment wake resumes the durable reply into its later authentication   │
 * │ wait.                                                                                    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: HTTP attachment replies wake through registered source subscriptions before   │
 * │   waiting for authentication.                                                            │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the rpc fixture with real SQLite and application resources; fixture cleanup closes  │
 * │ owned resources.                                                                         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect } from 'effect';

type Execution = typeof executionSchema.Type;

test.server.stable(
  'HTTP attachment replies wake through registered source subscriptions before waiting for authentication',
  { timeout: 15000 },
  async ({ rpc, resources, observeUntil, snapshotValues, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { client } = rpc;
    const download = Promise.withResolvers<void>();
    const peer = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch() {
        await download.promise;

        return new Response('Captured alpha evidence', {
          headers: { 'content-type': 'text/plain' }
        });
      }
    });

    resources.dispose(async () => {
      download.resolve();
      await peer.stop(true);
    });
    assert.ok(peer.port, 'missing source peer address');
    const evidenceUrl = new URL('/evidence.txt', peer.url).href;

    await rpc.runPromise(
      Effect.gen(function* () {
        const project = yield* client['projects.createProject']({ name: 'Readiness' });
        const source = yield* client['sources.addLink']({
          projectId: project.id,
          url: evidenceUrl
        });
        const note = yield* client['notes.createNote']({
          project: project.id,
          title: 'Chat'
        });

        yield* client['notes.postMessage']({
          noteId: note.id,
          text: 'Explain the evidence',
          sourceIds: [source.id]
        });
        const request = yield* client['notes.requestReply']({ noteId: note.id });
        const reply = (ready: (execution: Execution) => boolean) =>
          observeUntil(
            snapshotValues(
              client['workflows.executions.live']({
                workflows: ['conversation-reply/v1'],
                correlationId: request.requestId,
                limit: 10
              })
            ),
            ({ items }) => items.some(ready)
          ).pipe(Effect.map(({ items }) => items.find(ready)!));

        yield* client['system.startWorkers']({});
        const waiting = yield* reply((execution) => execution.status === 'suspended');

        assert.strictEqual(waiting.configurationWaitReason, null);
        const before = yield* client['notes.replySnapshot']({ requestId: request.requestId });

        assert.strictEqual(before.pendingAttachments?.length, 1);
        download.resolve();
        // The registered wake subscription must resume the actual dispatched reply.
        yield* reply((execution) => execution.configurationWaitReason !== null);
        const after = yield* client['notes.replySnapshot']({ requestId: request.requestId });

        assert.strictEqual(after.pendingAttachments, undefined);
        assert.strictEqual(after.messages[0]?.attachments[0]?.sourceId, source.id);
        assert.strictEqual(
          after.messages[0]?.attachments[0]?.snapshotId,
          (yield* client['sources.sourceProcessing']({ id: source.id })).documentId
        );
      })
    );
  }
);
