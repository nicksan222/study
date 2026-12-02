import { materialSearchInputSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Requests reply and title generation over native RPC while signed out and verifies  │
 * │ both enter durable configuration waits without scheduled clocks. Note messages           │
 * │ remain pending and visible.                                                              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Covers durable sign-in waits, atomic Ask reopen and exact reply provenance.            │
 * │ - Exercises bounded Material-only search through the native service composition.         │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the rpc fixture with real SQLite and application resources; fixture cleanup closes  │
 * │ owned resources.                                                                         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect, Schema } from 'effect';

import { hasOneConfigurationWait } from '#testing/workflow-engine';

test.server.stable(
  'a reply requested over RPC reaches the durable sign-in wait',
  { timeout: 10000 },
  async ({ rpc, observeUntil, snapshotValues, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const client = rpc.client;
    // A durable sign-in wait is one execution of the workflow suspended on configuration.
    const awaitConfigurationWait = (workflow: string) =>
      observeUntil(
        snapshotValues(client['workflows.executions.live']({ workflows: [workflow], limit: 10 })),
        hasOneConfigurationWait
      );

    await rpc.app.workers.start();
    await rpc.runPromise(
      Effect.gen(function* () {
        const project = yield* client['projects.createProject']({ name: 'Note' });
        const note = yield* client['notes.createNote']({
          project: project.id,
          title: 'Chat'
        });

        yield* client['notes.postMessage']({
          noteId: note.id,
          text: 'Explain ATP'
        });
        const request = yield* client['notes.requestReply']({ noteId: note.id });

        yield* awaitConfigurationWait('conversation-reply/v1');
        const untitled = yield* client['notes.createUntitledNote']({
          project: project.id
        });

        yield* client['notes.postMessage']({
          noteId: untitled.id,
          text: 'Study photosynthesis'
        });
        yield* client['notes.requestTitle']({ noteId: untitled.id });
        yield* awaitConfigurationWait('conversation-title/v1');

        const message = yield* client['notes.message']({ id: request.messageId });

        assert.ok(
          message.versions.find((version) => version.id === request.versionId)?.status === 'pending'
        );
        assert.strictEqual(
          (yield* client['notes.thread']({ noteId: note.id, limit: 10 })).items.length,
          2
        );
      })
    );
  }
);

test.server.stable(
  'atomic Ask returns its note and exact request over native HTTP RPC after process reopen',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const saved = await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const note = yield* client['notes.createNote']({ title: 'Atomic Ask' });
        const input = {
          noteId: note.id,
          intentKey: 'native-ask',
          expectedSelectionRevision: 0n,
          text: 'Exact note'
        };
        const result = yield* client['notes.ask'](input);

        assert.strictEqual(
          (yield* client['notes.message']({ id: result.userMessageId })).activeVersionId,
          result.userVersionId
        );
        expect(yield* client['notes.ask'](input)).toStrictEqual(result);

        return { input, result };
      })
    );

    await rpc.reopen();
    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;

        expect(yield* client['notes.ask'](saved.input)).toStrictEqual(saved.result);
        expect(
          yield* client['notes.replyVersion']({
            noteId: saved.input.noteId,
            messageId: saved.result.messageId,
            versionId: saved.result.versionId
          })
        ).toStrictEqual({ state: 'available', requestId: saved.result.requestId });
        assert.strictEqual(
          (yield* client['notes.thread']({
            noteId: saved.input.noteId,
            limit: 10
          })).items.length,
          2
        );
      })
    );
  }
);

test.server.stable(
  'native Material search binds bounded canonical targets without mixing catalog kinds',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const project = yield* client['projects.createProject']({ name: 'NativeSearchToken' });
        const material = yield* client['materials.create']({
          title: 'NativeSearchToken',
          content: { kind: 'flashcards', cards: [{ front: 'Question', back: 'Answer' }] },
          publish: true
        });
        const found = yield* client['system.materialSearch'](
          Schema.decodeUnknownSync(materialSearchInputSchema)({
            query: '  NativeSearchToken  ',
            limit: 1
          })
        );

        assert.strictEqual(found.hits.length, 1);
        assert.ok(found.hits[0]?.kind === 'material');
        expect(found.hits[0]?.target).toStrictEqual({
          type: 'material',
          materialId: material.id,
          versionId: material.version.id,
          materialKind: 'flashcards'
        });
        expect(
          yield* client['system.materialSearch']({
            query: 'NativeSearchToken',
            limit: 1,
            project: project.id
          })
        ).toStrictEqual({ hits: [] });
      })
    );
  }
);

test.server.stable(
  'plain note edits survive closing and reopening native HTTP RPC',
  async ({ rpc, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const text =
      'River garden field notebook\n\nFirst observation corrected.\n\nMiddle observation corrected.\n\nLast observation corrected.';

    const saved = await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const note = yield* client['notes.createNote']({ title: 'River garden field notebook' });
        let message = yield* client['notes.postMessage']({
          noteId: note.id,
          text: 'Original observation',
          requestReply: false
        });

        for (const content of [
          'First observation corrected.',
          'First observation corrected.\n\nMiddle observation corrected.',
          text
        ]) {
          message = yield* client['notes.editMessage']({
            messageId: message.id,
            expectedActiveVersionId: message.activeVersionId ?? undefined,
            text: content
          });
        }

        return { note, message };
      })
    );

    await rpc.reopen();
    await rpc.runPromise(
      Effect.gen(function* () {
        const client = rpc.client;
        const thread = yield* client['notes.thread']({ noteId: saved.note.id, limit: 100 });

        assert.strictEqual(thread.items.length, 1);
        const message = thread.items[0]!;

        assert.strictEqual(message.id, saved.message.id);
        assert.strictEqual(message.role, 'user');
        assert.strictEqual(message.activeVersionId, saved.message.activeVersionId);
        assert.strictEqual(
          message.versions.find((version) => version.id === message.activeVersionId)?.text,
          text
        );
        const notes = yield* client['notes.notes']({ limit: 100 });

        assert.strictEqual(notes.items.length, 1);
        assert.strictEqual(notes.items[0]?.id, saved.note.id);
      })
    );
  }
);
