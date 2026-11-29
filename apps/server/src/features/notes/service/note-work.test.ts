/** @file Verifies workflow discovery and cancellation state over native HTTP RPC. */

import { eq, workflow_executions } from '@study/db';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Notes } from '#server/features/notes/service/index';
import { Sources } from '#server/features/sources/index';

test.server.stable(
  'note work RPC scopes active executions, paginates, and preserves canonical cancellation state',
  async ({ rpc, server, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const client = rpc.client;
    const db = server.store.db.orm;

    const { note, other, source } = await rpc.runPromise(
      Effect.gen(function* () {
        const note = yield* client['notes.createNote']({ title: 'Study' });
        const other = yield* client['notes.createNote']({ title: 'Other' });
        const source = yield* client['sources.createSource']({
          name: 'lecture.txt',
          bytes: new TextEncoder().encode('Lecture notes'),
          projectId: null
        });

        yield* client['notes.postMessage']({
          noteId: note.id,
          text: 'Question',
          requestReply: false
        });
        yield* client['notes.postMessage']({
          noteId: other.id,
          text: 'Other question',
          requestReply: false
        });

        return { note, other, source };
      })
    );
    const { processing, transform, reply, foreignReply } = await server.run(
      Effect.gen(function* () {
        const notes = yield* Notes;
        const sources = yield* Sources;
        const processing = yield* sources.sourceProcessing(source.id);
        const capture = yield* notes.captureNoteContext({
          noteId: note.id,
          intentKey: 'work-test',
          instruction: 'Organize notes',
          preferences: {}
        });
        const transform = yield* notes.requestPageTransform({
          contextRequestId: capture.requestId,
          title: 'Study guide',
          operations: ['clarity']
        });

        yield* notes.postMessage({
          noteId: note.id,
          text: '',
          sourceIds: [source.id],
          requestReply: false
        });

        const reply = yield* notes.requestReply({ noteId: note.id });
        const foreignReply = yield* notes.requestReply({ noteId: other.id });

        return { processing, transform, reply, foreignReply };
      })
    );

    for (const [id, correlationId, createdAt] of [
      ['reply-work', reply.requestId, 20n],
      ['z-attachment-work', processing.requestId, 20n],
      ['transform-work', transform.id, 30n],
      ['foreign-work', foreignReply.requestId, 40n]
    ] as const)
      db.insert(workflow_executions)
        .values({
          execution_id: id,
          workflow_tag: 'test',
          version: 1,
          payload: JSON.stringify({ event: { correlationId } }),
          status: 'running',
          created_at: createdAt,
          updated_at: createdAt
        })
        .run();

    await rpc.runPromise(
      Effect.gen(function* () {
        const first = yield* client['notes.noteWork']({
          noteId: note.id,
          limit: 2
        });

        expect(first.items.map((item) => item.kind)).toStrictEqual(['transform', 'attachment']);
        expect(first.items.map((item) => item.title)).toStrictEqual(['Study guide', 'lecture.txt']);
        assert.ok(first.items.every((item) => item.execution.canCancel));
        assert.ok(first.next);
        const second = yield* client['notes.noteWork']({
          noteId: note.id,
          limit: 2,
          before: first.next
        });

        expect(second.items.map((item) => item.execution.id)).toStrictEqual(['reply-work']);
        assert.strictEqual(second.next, null);
        db.update(workflow_executions)
          .set({ cancellation_mode: 'safe', status: 'cancelling' })
          .where(eq(workflow_executions.execution_id, 'reply-work'))
          .run();
        const cancelling = yield* client['notes.noteWork']({ noteId: note.id, limit: 100 });

        assert.strictEqual(
          cancelling.items.find((item) => item.kind === 'reply')?.execution.status,
          'cancelling'
        );
        assert.strictEqual(
          cancelling.items.find((item) => item.kind === 'reply')?.execution.canCancel,
          false
        );
        db.update(workflow_executions)
          .set({ status: 'cancelled', result: null })
          .where(eq(workflow_executions.execution_id, 'reply-work'))
          .run();
        assert.strictEqual(
          (yield* client['notes.noteWork']({ noteId: note.id, limit: 100 })).items.length,
          2
        );
        expect(
          (yield* client['notes.noteWork']({ noteId: other.id, limit: 100 })).items.map(
            (item) => item.execution.id
          )
        ).toStrictEqual(['foreign-work']);
        yield* client['notes.deleteNote']({ id: note.id });
        const error = yield* Effect.flip(client['notes.noteWork']({ noteId: note.id, limit: 100 }));

        expect(error).toMatchObject({ kind: 'not_found' });
      })
    );
  }
);
