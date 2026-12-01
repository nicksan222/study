/**
 * @file Genuine learning deletion uses exact output ownership; Pages, Notes and independent
 * outputs retain their own lifetimes through native RPC, rollback, retry and retirement.
 */
import { MaterialsRpc } from '@study/contracts';
import { sql } from '@study/db';
import * as s from '@study/db';
import { workflowStore } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema, Exit } from 'effect';
import { RpcTest } from 'effect/rpc';
import { Activity, DurableDeferred, Workflow, WorkflowEngine } from 'effect/workflow';

import { Materials } from '#server/features/materials/index';
import { MaterialsRpcLive } from '#server/features/materials/rpc/index';
import {
  materialDeletionWorkflow,
  materialDeletionHandler
} from '#server/features/materials/workflows/deletion';
import { materialGenerationWorkflow } from '#server/features/materials/workflows/generation';
import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';
import { testLiveQueries } from '#testing/live-queries';
import {
  acceptMaterialDeletion,
  cleanupMaterial,
  deletionDocument,
  learningGeneration,
  materialDeletionEvent,
  queueLearningGeneration
} from '#testing/material-deletion';
import { assertScrubbed, awaitNativeStatus } from '#testing/note-deletion';
import { pageTransformFixture } from '#testing/page-transform';

const content = (text: string) => ({
  kind: 'flashcards' as const,
  cards: [{ front: text, back: 'Answer' }]
});

test.server.stable(
  'native RPC deletes only its exact learning output, preserving shared authored evidence, raw captures and independent outputs',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const f = await pageTransformFixture(databases);

    try {
      const m = await f.use(Materials);
      const chats = await f.use(Notes);
      const evidence = await (
        await f.use(Pages)
      ).create({
        createKey: crypto.randomUUID(),
        title: 'Shared evidence',
        document: deletionDocument('Independent exact evidence'),
        inputs: [],
        citations: []
      });

      assert.ok(evidence.version);
      const source = { kind: 'page' as const, versionId: evidence.version.id };
      const root = await m.create({
        title: 'Root',
        content: content('ORIGINAL_DELETE_ONLY'),
        inputs: [source],
        publish: true
      });

      await m.updateDescription({
        id: root.id,
        description: 'PRIVATE_DESCRIPTION_DELETE_ONLY',
        expectedDescription: null
      });
      const kept = await m.create({
        title: 'Kept',
        content: content('Intentional independent output'),
        inputs: [source],
        publish: true
      });
      const note = await chats.createUntitledNote({});

      await chats.postMessage({ noteId: note.id, text: 'Retained raw note', requestReply: false });
      await chats.updateNoteSelection({
        noteId: note.id,
        expectedRevision: 0n,
        targets: [{ input: source, scope: { kind: 'document' } }]
      });
      const capture = await chats.captureNoteContext({
        noteId: note.id,
        intentKey: 'independent-capture',
        instruction: 'Independent raw instruction',
        preferences: {}
      });

      await m.attach({ materialId: root.id, noteId: note.id });
      const input = await f.run(
        Effect.gen(function* () {
          const rpc = yield* RpcTest.makeClient(MaterialsRpc);
          const preview = yield* rpc['materials.previewDeletion']({ materialId: root.id });

          expect(preview.versionIds).toStrictEqual([root.version.id]);
          expect(preview.noteIds).toStrictEqual([note.id]);
          const input = { materialId: root.id, token: preview.token };
          const accepted = yield* rpc['materials.requestDeletion'](input);

          assert.ok(accepted.status === 'pending');
          expect(accepted.materialIds).toStrictEqual([root.id]);
          expect(yield* rpc['materials.requestDeletion'](input)).toStrictEqual(accepted);
          assert.ok(
            (yield* Effect.flip(rpc['materials.materialVersion']({ id: root.version.id }))).kind ===
              'not_found'
          );

          return input;
        }).pipe(Effect.provide(MaterialsRpcLive.pipe(Layer.provide(testLiveQueries))))
      );

      await f.reopen();
      await cleanupMaterial(f, root.id, assert);
      await f.reopen();
      const materials = await f.use(Materials);
      const notes = await f.use(Notes);

      expect((await materials.material({ id: kept.id })).version).toStrictEqual(kept.version);
      expect(await (await f.use(Pages)).version({ id: evidence.version.id })).toStrictEqual(
        evidence.version
      );
      expect(await notes.noteContext({ requestId: capture.requestId })).toStrictEqual(capture);
      assert.ok(
        (await notes.thread({ noteId: note.id, limit: 10 })).items[0]?.versions[0]?.text ===
          'Retained raw note'
      );
      const completed = await materials.deletion({ materialId: root.id });

      assert.ok(completed.status === 'completed');
      expect(await materials.requestDeletion(input)).toStrictEqual(completed);
      expect(
        (await materials.materials({ limit: 10, archived: false })).items.map((item) => item.id)
      ).toStrictEqual([kept.id]);
      assertScrubbed(f, assert, 'ORIGINAL_DELETE_ONLY');
      assertScrubbed(f, assert, 'PRIVATE_DESCRIPTION_DELETE_ONLY');
      expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
    } finally {
      await f.close();
    }
  }
);

test.server.stable(
  'learning deletion preview rejects substituted identity, new versions and newly attached notes without persisting a barrier',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const f = await pageTransformFixture(databases);

    try {
      const m = await f.use(Materials);
      const root = await m.create({ title: 'Root', content: content('Old'), publish: true });
      const other = await m.create({ title: 'Other', content: content('Other'), publish: true });
      const first = await m.previewDeletion({ materialId: root.id });

      await expect(
        m.requestDeletion({ materialId: other.id, token: first.token })
      ).rejects.toMatchObject({ kind: 'invalid_input' });
      await m.createVersion({ materialId: root.id, content: content('New'), publish: true });
      await expect(
        m.requestDeletion({ materialId: root.id, token: first.token })
      ).rejects.toMatchObject({ kind: 'invalid_input' });
      const second = await m.previewDeletion({ materialId: root.id });
      const note = await (await f.use(Notes)).createUntitledNote({});

      await m.attach({ materialId: root.id, noteId: note.id });
      await expect(
        m.requestDeletion({ materialId: root.id, token: second.token })
      ).rejects.toMatchObject({ kind: 'invalid_input' });
      assert.strictEqual(f.context.db.orm.select().from(s.material_deletions).all().length, 0);
    } finally {
      await f.close();
    }
  }
);

test.server.stable(
  'learning deletion barrier and outbox roll back together on event persistence failure',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const f = await pageTransformFixture(databases);

    try {
      const m = await f.use(Materials);
      const root = await m.create({
        title: 'Rollback',
        content: content('ROLLBACK_PRIVATE'),
        publish: true
      });

      f.context.db.exec(
        "CREATE TRIGGER reject_material_intent BEFORE INSERT ON workflow_events WHEN NEW.type='MaterialDeletionRequested' BEGIN SELECT RAISE(ABORT,'injected'); END"
      );
      await expect(acceptMaterialDeletion(f, root.id)).rejects.toSatisfy(() => true);
      assert.strictEqual(f.context.db.orm.select().from(s.material_deletions).all().length, 0);
      assert.strictEqual(
        f.context.db.orm.select().from(s.material_deletion_members).all().length,
        0
      );
      assert.strictEqual(
        f.context.db.orm.select().from(s.material_deletion_requests).all().length,
        0
      );
      expect((await m.material({ id: root.id })).version).toStrictEqual(root.version);
    } finally {
      await f.close();
    }
  }
);

for (const doubleFailure of [false, true])
  test.server.stable(
    `failed cleanup retries after restart and fences stale completion (failure settlement blocked=${doubleFailure})`,
    async ({ databases, assert: assertions, expect }) => {
      const assert: test.Assert = assertions;

      const f = await pageTransformFixture(databases);

      try {
        const root = await (
          await f.use(Materials)
        ).create({ title: 'Root', content: content('RETRY_CLEANUP_MARKER'), publish: true });
        const accepted = await acceptMaterialDeletion(f, root.id);

        f.context.db.orm.run(
          sql.raw(
            `CREATE TRIGGER reject_material_scrub BEFORE DELETE ON material_flashcard_versions BEGIN SELECT RAISE(ABORT,'injected'); END`
          )
        );

        if (doubleFailure)
          f.context.db.orm.run(
            sql.raw(
              `CREATE TRIGGER reject_material_failure BEFORE UPDATE ON material_deletions WHEN NEW.status='failed' BEGIN SELECT RAISE(ABORT,'injected'); END`
            )
          );

        await cleanupMaterial(f, root.id, assert).catch(() => undefined);
        const failed = await (await f.use(Materials)).deletion({ materialId: root.id });

        assert.strictEqual(failed.status, doubleFailure ? 'pending' : 'failed');
        await Effect.runPromise(
          awaitNativeStatus(f, `material-cleanup/${accepted.operationId}/1`, 'completed')
        );
        assert.ok(
          workflowStore(f.context).execution(`material-cleanup/${accepted.operationId}/1`)!
            .status === 'completed'
        );
        f.context.db.orm.run(sql.raw('DROP TRIGGER reject_material_scrub'));

        if (doubleFailure) f.context.db.orm.run(sql.raw('DROP TRIGGER reject_material_failure'));

        await f.reopen();
        const m = await f.use(Materials);
        const retry = await m.retryDeletion({ materialId: root.id });

        assert.strictEqual(retry.attempt, 2);
        const stale = await m.failMaterialDeletion({
          materialId: root.id,
          attempt: 1,
          errorKind: 'internal'
        });

        assert.ok(stale.status === 'pending');
        assert.strictEqual(stale.attempt, 2);
        assert.strictEqual(materialDeletionEvent(f, root.id, assert).attempt, 2);
        await cleanupMaterial(f, root.id, assert);
        assertScrubbed(f, assert, 'RETRY_CLEANUP_MARKER');
        const completed = await m.deletion({ materialId: root.id });

        assert.ok(completed.status === 'completed');
        expect(await m.retryDeletion({ materialId: root.id })).toStrictEqual(completed);
      } finally {
        await f.close();
      }
    }
  );

test.server.stable(
  'native retirement rejects late checkpoints and deferred delivery while unrelated execution survives',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const f = await pageTransformFixture(databases);

    try {
      const saved = await learningGeneration(f, assert);

      queueLearningGeneration(f);
      const versionId = await f.execute(f.event(saved.request.id), 'original-generation');
      const output = await (await f.use(Materials)).materialVersion({ id: versionId });

      const event = f.event(saved.request.id);

      const gate = DurableDeferred.make('private-material-gate');

      const independentGate = DurableDeferred.make('independent-material-gate');

      const independent = Workflow.make('independent-material-deletion-test', {
        payload: { id: Schema.String },
        idempotencyKey: ({ id }) => id,
        success: Schema.String
      });

      const pausedGeneration = Effect.gen(function* () {
        yield* Activity.make({
          name: 'private-material-partial',
          success: Schema.String,
          execute: Effect.succeed('PRIVATE_NATIVE_CHECKPOINT_DELETE')
        });

        yield* DurableDeferred.await(gate);

        return output.id;
      });

      await f.runEngine(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;

          const m = yield* Materials;

          yield* engine.register(materialGenerationWorkflow, () => pausedGeneration);

          yield* engine.register(independent, () =>
            DurableDeferred.await(independentGate).pipe(Effect.as('kept'))
          );

          yield* engine.register(materialDeletionWorkflow, materialDeletionHandler);

          for (const [executionId, tag] of [
            ['retire-material-run', materialGenerationWorkflow._tag],
            ['keep-material-run', independent._tag],
            ['material-native-cleanup', materialDeletionWorkflow._tag]
          ]) {
            f.context.db.orm
              .insert(s.workflow_executions)
              .values({
                execution_id: executionId,
                workflow_tag: tag,
                version: 1,
                payload:
                  executionId === 'retire-material-run'
                    ? JSON.stringify(
                        Schema.encodeSync(
                          Schema.toCodecJson(materialGenerationWorkflow.payloadSchema)
                        )({ event })
                      )
                    : '{}',
                status: 'suspended',
                created_at: 1n,
                updated_at: 1n
              })
              .run();
          }

          yield* engine.execute(materialGenerationWorkflow, {
            executionId: 'retire-material-run',
            payload: { event },
            discard: true
          });

          yield* engine.execute(independent, {
            executionId: 'keep-material-run',
            payload: { id: 'keep' },
            discard: true
          });

          yield* awaitNativeStatus(f, 'retire-material-run', 'suspended');

          yield* awaitNativeStatus(f, 'keep-material-run', 'suspended');

          const p = yield* m.previewDeletion({ materialId: output.material_id });

          yield* m.requestDeletion({
            materialId: output.material_id,
            token: p.token
          });

          const deletion = materialDeletionEvent(f, output.material_id, assert);

          yield* engine.execute(materialDeletionWorkflow, {
            executionId: 'material-native-cleanup',
            payload: { event: deletion }
          });

          assert.ok((yield* m.deletion({ materialId: output.material_id })).status === 'completed');

          assert.ok(
            workflowStore(f.context).execution('retire-material-run')?.status === 'cancelled'
          );

          assert.ok(
            workflowStore(f.context).execution('keep-material-run')?.status === 'suspended'
          );

          yield* engine.deferredDone(gate, {
            workflowName: materialGenerationWorkflow._tag,
            executionId: 'retire-material-run',
            deferredName: gate.name,
            exit: Exit.void
          });

          yield* engine.deferredDone(independentGate, {
            workflowName: independent._tag,
            executionId: 'keep-material-run',
            deferredName: independentGate.name,
            exit: Exit.void
          });

          yield* awaitNativeStatus(f, 'keep-material-run', 'completed');

          assertScrubbed(f, assert, 'PRIVATE_NATIVE_CHECKPOINT_DELETE');
        })
      );
    } finally {
      await f.close();
    }
  }
);
