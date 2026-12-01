import { PagesRpc } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises guarded Page editing through native RPC and SQLite.                      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Covers racing saves, retained conflicts, reopen and guarded restoration.               │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses real native handlers and SQLite; no remote provider is contacted.                   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { createBlock } from '@study/contracts';
import { sql, eq } from '@study/db';
import * as s from '@study/db';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Pages } from '#server/features/pages/index';
import { PagesRpcLive } from '#server/features/pages/rpc/index';
import { testLiveQueries } from '#testing/live-queries';
import { makeMaterialOutput } from '#testing/material-output';

const paragraph = (text: string) =>
  createBlock({ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] });

const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

test.server.stable(
  'native saves race on one expected revision, retain both rich alternatives and replay after reopen',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const host = await feature(
      PagesRpcLive.pipe(Layer.provide(testLiveQueries), Layer.provideMerge(Pages.layer))
    );
    let pages = await host.use(Pages);

    const stable = createBlock({ type: 'math', expression: 'x² + y²' });

    const original = await pages.create({
      createKey: 'native-edit-original',
      inputs: [],
      citations: [],
      title: 'Standalone',
      document: { blocks: [stable, paragraph('alpha')], meta }
    });

    const a = {
      pageId: original.id,
      expectedVersionId: original.version!.id,
      key: 'a',
      document: { blocks: [stable, paragraph('First')], meta }
    };

    const b = {
      ...a,
      key: 'b',
      document: {
        blocks: [
          stable,
          createBlock(
            { type: 'code', language: 'ts', code: 'const x = 2;' },
            { type: 'authored' },
            a.document.blocks[1]!.id
          )
        ],
        meta
      }
    };

    const save = (value: typeof a) =>
      host.run(
        Effect.scoped(
          Effect.gen(function* () {
            const rpc = yield* RpcTest.makeClient(PagesRpc, { flatten: true });

            return yield* rpc('pages.save', value);
          })
        )
      );

    const results = await Promise.all([save(a), save(b)]);

    expect(results.map((r) => r.outcome).sort()).toStrictEqual(['conflict', 'saved']);

    const winner = results.find((r) => r.outcome === 'saved')!;

    const loser = results.find((r) => r.outcome === 'conflict')!;

    const comparison = await pages.compare({
      beforeVersionId: original.version!.id,
      proposedVersionId: loser.submittedVersionId,
      currentVersionId: winner.submittedVersionId
    });

    assert.ok(comparison.evidence === 'structural_only');

    assert.ok(comparison.proposed.document.blocks.length > 0);

    assert.ok(comparison.proposedChanges.some((change) => change.kind === 'inserted'));

    assert.ok(!comparison.proposedChanges.some((change) => change.blockId === stable.id));

    assert.strictEqual(host.context.db.orm.select().from(s.pages).all().length, 1);

    const retainedBlock = host.context.db.orm
      .select()
      .from(s.page_versions)
      .where(eq(s.page_versions.id, loser.submittedVersionId))
      .get()!;

    assert.throws(() =>
      host.context.db.orm
        .update(s.blocks)
        .set({ text: 'tampered' })
        .where(eq(s.blocks.document_id, retainedBlock.content_snapshot_id))
        .run()
    );

    assert.throws(() => host.context.db.orm.delete(s.page_edit_receipts).run());

    const output = makeMaterialOutput(host.context);

    const beforeFailure = output();

    const retryable = {
      ...a,
      key: 'transaction-failure',
      expectedVersionId: winner.submittedVersionId,
      document: { blocks: [stable, paragraph('Atomic content')], meta }
    };

    host.context.db.orm.run(
      sql`CREATE TRIGGER reject_edit_event BEFORE INSERT ON workflow_events WHEN NEW.type='PagePublished' BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END`
    );

    await expect(save(retryable)).rejects.toSatisfy(() => true);

    expect(output()).toStrictEqual(beforeFailure);

    host.context.db.orm.run(sql`DROP TRIGGER reject_edit_event`);

    const retried = await save(retryable);

    assert.ok(retried.outcome === 'saved');

    assert.strictEqual((await save(retryable)).submittedVersionId, retried.submittedVersionId);

    assert.throws(() =>
      host.context.db.orm
        .delete(s.page_versions)
        .where(eq(s.page_versions.id, loser.submittedVersionId))
        .run()
    );

    await host.reopen();
    pages = await host.use(Pages);

    const replay = await save(a);

    assert.ok(replay.replayed === true);

    assert.strictEqual(replay.submittedVersionId, results[0]!.submittedVersionId);

    await expect(
      pages.save({ ...a, document: { blocks: [paragraph('changed intent')], meta } })
    ).rejects.toMatchObject({ kind: 'invalid_input' });

    const undo = await pages.restore({
      pageId: original.id,
      expectedVersionId: retried.submittedVersionId,
      restoreVersionId: original.version!.id,
      key: 'undo'
    });

    assert.ok(undo.outcome === 'saved');

    const concurrent = await save({
      ...a,
      expectedVersionId: undo.submittedVersionId,
      key: 'after-undo',
      document: { blocks: [stable, paragraph('Later manual edit')], meta }
    });

    const staleUndo = await pages.restore({
      pageId: original.id,
      expectedVersionId: undo.submittedVersionId,
      restoreVersionId: original.version!.id,
      key: 'stale-undo'
    });

    assert.ok(staleUndo.outcome === 'conflict');

    assert.strictEqual(staleUndo.currentVersionId, concurrent.submittedVersionId);

    assert.strictEqual(
      (await pages.page({ id: original.id })).version!.id,
      concurrent.submittedVersionId
    );

    assert.strictEqual(host.context.db.orm.select().from(s.pages).all().length, 1);
  }
);

test.server.stable(
  'retires only one selected authored note version',
  async ({ feature, expect }) => {
    const { context, run } = await feature(Pages.layer);

    await run(
      Effect.gen(function* () {
        const pages = yield* Pages;
        const original = yield* pages.create({
          createKey: 'single-version-delete',
          inputs: [],
          citations: [],
          title: 'Notes',
          document: { blocks: [paragraph('First')], meta }
        });
        const second = yield* pages.save({
          pageId: original.id,
          expectedVersionId: original.version!.id,
          key: 'second',
          document: { blocks: [paragraph('Second')], meta }
        });
        const third = yield* pages.save({
          pageId: original.id,
          expectedVersionId: second.submittedVersionId,
          key: 'third',
          document: { blocks: [paragraph('Third')], meta }
        });
        const scope = {
          pageId: original.id,
          keepLatest: 1,
          versionId: second.submittedVersionId
        };
        const preview = yield* pages.previewHistory(scope);

        expect(preview.versionIds).toEqual([second.submittedVersionId]);
        yield* pages.retireHistory({ ...scope, token: preview.token });
        expect((yield* pages.version({ id: original.version!.id })).document.blocks.length).toBe(1);
        expect(
          (yield* pages.version({ id: third.submittedVersionId })).document.blocks.length
        ).toBe(1);
        expect((yield* Effect.flip(pages.version({ id: second.submittedVersionId }))).kind).toBe(
          'not_found'
        );
        expect(context.db.orm.all(sql`PRAGMA foreign_key_check`)).toEqual([]);
      })
    );
  }
);
