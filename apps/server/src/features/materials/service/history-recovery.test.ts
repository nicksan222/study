/**
 * @file Injects SQLite failures while native history cleanup and publication ownership remain
 * active, then checks rollback, failed settlement, restart and exact attempt fencing.
 */
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Materials } from '#server/features/materials/index';
import { acceptMaterialDeletion, cleanupMaterial } from '#testing/material-deletion';
import { acceptHistory, cleanupHistory } from '#testing/material-history';
import { assertScrubbed, awaitNativeStatus } from '#testing/note-deletion';
import { pageTransformFixture } from '#testing/page-transform';
import { withTestPublication } from '#testing/publication';

for (const failSettlement of [false, true]) {
  test.server.stable(
    `injected cleanup failure ${failSettlement ? 'and failed state persistence' : 'with durable failure'} rolls back and recovers after reopen`,
    async ({ databases, expect, assert: assertions }) => {
      const assert: test.Assert = assertions;

      const f = await pageTransformFixture(databases);

      try {
        const m = await f.use(Materials);
        const root = await m.create({
          title: 'Atomic pruning',
          publish: true,
          content: {
            kind: 'flashcards',
            cards: [{ front: 'flowchart TD\nA[ROLLBACK_HISTORY_PRIVATE]', back: 'Answer' }]
          }
        });
        const current = await m.createVersion({
          materialId: root.id,
          publish: true,
          content: {
            kind: 'flashcards',
            cards: [{ front: 'flowchart TD\nA[ROLLBACK_CURRENT_KEEP]', back: 'Answer' }]
          }
        });
        const saved = {
          root,
          current,
          currentVersion: await m.materialVersion({ id: current.id })
        };

        await acceptHistory(f, saved.root.id, 'history-rollback');

        const before = f.context.db.orm.select().from(s.material_flashcard_versions).all();
        const entriesBefore = f.context.db.orm.select().from(s.material_flashcard_entries).all();

        f.context.db.orm.run(
          sql`CREATE TRIGGER reject_history_cleanup BEFORE DELETE ON material_flashcard_versions BEGIN SELECT RAISE(ABORT,'injected cleanup'); END`
        );

        if (failSettlement)
          f.context.db.orm.run(
            sql`CREATE TRIGGER reject_history_failure BEFORE UPDATE OF status ON material_history_prunes WHEN NEW.status='failed' BEGIN SELECT RAISE(ABORT,'injected settlement'); END`
          );

        await expect(cleanupHistory(f, 'history-rollback', assert)).rejects.toSatisfy(() => true);

        await Effect.runPromise(
          awaitNativeStatus(f, 'history-test/history-rollback/1', 'completed')
        );

        const state = await m.historyPrune({ operationId: 'history-rollback' });

        assert.strictEqual(state.status, failSettlement ? 'pending' : 'failed');

        assert.ok(state.completedAt === null);

        expect(f.context.db.orm.select().from(s.material_flashcard_versions).all()).toStrictEqual(
          before
        );
        expect(f.context.db.orm.select().from(s.material_flashcard_entries).all()).toStrictEqual(
          entriesBefore
        );

        assert.ok(
          f.context.db.orm
            .select()
            .from(s.material_flashcard_versions)
            .where(eq(s.material_flashcard_versions.version_id, saved.root.version.id))
            .get()
        );

        await expect(acceptMaterialDeletion(f, saved.root.id)).rejects.toSatisfy(() => true);

        f.context.db.orm.run(sql`DROP TRIGGER reject_history_cleanup`);

        if (failSettlement) f.context.db.orm.run(sql`DROP TRIGGER reject_history_failure`);

        await f.reopen();

        const reopened = await f.use(Materials);
        const retry = await reopened.retryHistoryPrune({ operationId: state.operationId });

        assert.strictEqual(retry.attempt, 2);
        assert.strictEqual(
          (await reopened.retryHistoryPrune({ operationId: state.operationId })).attempt,
          2
        );
        assert.ok(
          (
            await reopened.failMaterialHistory({
              operationId: state.operationId,
              attempt: 1,
              errorKind: 'internal'
            })
          ).status === 'pending'
        );
        await f.run(
          withTestPublication(
            f.context,
            Effect.gen(function* () {
              assert.ok(
                (yield* (yield* Materials).finishMaterialHistory({
                  operationId: state.operationId,
                  attempt: 1
                })).status === 'pending'
              );
            }).pipe(Effect.provide(f.domain()))
          )
        );
        expect(f.context.db.orm.select().from(s.material_flashcard_versions).all()).toStrictEqual(
          before
        );

        await cleanupHistory(f, state.operationId, assert);

        await f.reopen();

        assertScrubbed(f, assert, 'ROLLBACK_HISTORY_PRIVATE');

        const final = await f.use(Materials);
        const completed = await final.historyPrune({ operationId: state.operationId });

        assert.ok(completed.status === 'completed');
        assert.strictEqual(completed.attempt, 2);
        assert.strictEqual(
          (await final.retryHistoryPrune({ operationId: state.operationId })).attempt,
          2
        );
        expect(await final.materialVersion({ id: saved.current.id })).toStrictEqual(
          saved.currentVersion
        );
        await acceptMaterialDeletion(f, saved.root.id);

        await cleanupMaterial(f, saved.root.id, assert);

        await f.reopen();

        assertScrubbed(f, assert, 'ROLLBACK_CURRENT_KEEP');
      } finally {
        await f.close();
      }
    }
  );
}
