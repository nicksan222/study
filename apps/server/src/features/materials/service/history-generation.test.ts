/**
 * @file Generated learning history owns private retirement; exact authored inputs stay pinned
 * until release, and the cleanup proof rejects restoring private payload, result or ownership.
 */
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { workflowStore } from '@study/server';
import { test } from '@study/testing';

import { Materials } from '#server/features/materials/index';
import { makeGenerationRetirement } from '#server/features/materials/store/generation-retirement';
import { Pages } from '#server/features/pages/index';
import {
  deletionDocument,
  learningGeneration,
  queueLearningGeneration
} from '#testing/material-deletion';
import { acceptHistory, cleanupHistory } from '#testing/material-history';
import { assertScrubbed } from '#testing/note-deletion';
import type { PageTransformFixture } from '#testing/page-transform';
import { pageTransformFixture } from '#testing/page-transform';

function assertRetired(
  { assert: assertions, expect }: Pick<test.server.Context, 'assert' | 'expect'>,
  f: PageTransformFixture,
  requestId: string
) {
  const assert: test.Assert = assertions;

  const row = f.context.db.orm
    .select()
    .from(s.material_generation_requests)
    .where(eq(s.material_generation_requests.id, requestId))
    .get();

  assert.ok(row);
  assert.ok(row.payload === '{}');
  assert.ok(row.cancelled === true);
  assert.ok(row.result_version_id === null);
  assert.ok(row.result_hash === null);
  expect(
    f.context.db.orm
      .select()
      .from(s.material_evidence_inputs)
      .where(eq(s.material_evidence_inputs.request_id, requestId))
      .all()
  ).toStrictEqual([]);
}

for (const attemptInputFirst of [false, true])
  test.server.stable(
    `generated learning history preserves exact ownership when authored input retirement is ${attemptInputFirst ? 'attempted first' : 'not requested'}`,
    async ({ databases, assert: assertions, expect }) => {
      const assert: test.Assert = assertions;

      const f = await pageTransformFixture(databases);

      try {
        const saved = await learningGeneration(f, assert);
        const event = f.event(saved.request.id);

        queueLearningGeneration(f);
        const versionId = await f.execute(event, 'history-generated');
        const m = await f.use(Materials);
        const docs = await f.use(Pages);
        const output = await m.materialVersion({ id: versionId });

        assert.ok(output.content.kind === 'flashcards');
        assert.ok(!(output.content.kind !== 'flashcards'), 'Expected flashcards');
        const content = {
          kind: 'flashcards' as const,
          cards: output.content.cards.map(({ front, back }) => ({ front, back }))
        };
        const copy = await m.create({ title: 'Independent publication', content, publish: true });
        const current = await m.createVersion({
          materialId: output.material_id,
          content,
          publish: true
        });

        await docs.save({
          pageId: saved.input.id,
          expectedVersionId: saved.input.version.id,
          key: 'advance',
          document: deletionDocument('Current input')
        });
        const scope = { pageId: saved.input.id, keepLatest: 1 };

        if (attemptInputFirst) {
          const blocked = await docs.previewHistory(scope);

          expect(blocked.blockedVersionIds).toStrictEqual([saved.input.version.id]);
          await expect(
            docs.retireHistory({ ...scope, token: blocked.token })
          ).rejects.toMatchObject({ kind: 'invalid_input' });
        }

        const kept = { copy, current, owner: output.material_id, content, scope };
        const accepted = await acceptHistory(f, kept.owner, 'history-output');

        expect(accepted.candidateIds).toStrictEqual([versionId]);
        const owner = f.context.db.orm
          .select()
          .from(s.material_history_requests)
          .where(eq(s.material_history_requests.request_id, saved.request.id))
          .get();

        assert.ok(owner?.kind === 'generation');
        assert.ok(owner.operation_id === 'history-output');
        await cleanupHistory(f, 'history-output', assert);
        await f.reopen();
        assertRetired({ assert, expect }, f, saved.request.id);
        assertScrubbed(f, assert, 'HISTORY_PRIVATE_GENERATION');
        const native = workflowStore(f.context).execution('history-generated');

        assert.ok(native?.payload === '{}');
        assert.ok(native.result === null);
        const materials = await f.use(Materials);
        const pages = await f.use(Pages);

        assert.ok(
          (await materials.historyPrune({ operationId: 'history-output' })).status === 'completed'
        );
        assert.strictEqual(
          (await materials.material({ id: kept.owner })).version.id,
          kept.current.id
        );
        expect(await materials.materialVersion({ id: kept.copy.version.id })).toStrictEqual(
          kept.copy.version
        );
        expect((await materials.materialVersion({ id: kept.current.id })).content).toStrictEqual(
          kept.current.content
        );
        await expect(materials.materialVersion({ id: versionId })).rejects.toMatchObject({
          kind: 'not_found'
        });

        if (attemptInputFirst) {
          const preview = await pages.previewHistory(kept.scope);

          expect(preview.blockedVersionIds).toStrictEqual([]);
          await pages.retireHistory({ ...kept.scope, token: preview.token });
        }

        const calls = f.bodies.length;

        await expect(f.execute(event, 'late-history-generation')).rejects.toSatisfy(() => true);
        assert.strictEqual(f.bodies.length, calls);
        expect(
          f.context.db.orm
            .select()
            .from(s.material_history_requests)
            .where(eq(s.material_history_requests.request_id, saved.request.id))
            .get()
        ).toStrictEqual(owner);
        expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
      } finally {
        await f.close();
      }
    }
  );

test.server.stable(
  'completed learning generation cleanup proof rejects restoring private payload, result, pins or ownership',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const f = await pageTransformFixture(databases);

    try {
      const saved = await learningGeneration(f, assert);

      queueLearningGeneration(f);
      const versionId = await f.execute(f.event(saved.request.id), 'scrub-proof-generation');
      const m = await f.use(Materials);
      const output = await m.materialVersion({ id: versionId });

      await m.createVersion({
        materialId: output.material_id,
        content: {
          kind: 'flashcards',
          cards: [{ front: 'Current proof output', back: 'Current' }]
        },
        publish: true
      });
      const owner = output.material_id;
      const retirement = () => makeGenerationRetirement(f.context);

      assert.ok(retirement().isScrubbed(saved.request.id) === false);
      await acceptHistory(f, owner, 'scrub-shape-proof');
      assert.ok(retirement().isScrubbed(saved.request.id) === false);
      await cleanupHistory(f, 'scrub-shape-proof', assert);
      await f.reopen();
      assert.ok(retirement().isScrubbed(saved.request.id) === true);
      assert.ok(retirement().isScrubbed('missing') === false);

      for (const patch of [
        sql`payload='{ }'`,
        sql`payload='{"private":"body"}'`,
        sql`cancelled=0`,
        sql`result_version_id=${versionId},result_hash='restored'`
      ])
        assert.throws(() =>
          f.context.db.orm.run(
            sql`UPDATE material_generation_requests SET ${patch} WHERE id=${saved.request.id}`
          )
        );

      assert.throws(() =>
        f.context.db.orm
          .insert(s.material_evidence_inputs)
          .values({
            request_id: saved.request.id,
            page_version_id: saved.input.version.id,
            position: 0n
          })
          .run()
      );
      assert.throws(() =>
        f.context.db.orm
          .update(s.material_history_requests)
          .set({ kind: 'publication' })
          .where(eq(s.material_history_requests.request_id, saved.request.id))
          .run()
      );
      assert.ok(retirement().isScrubbed(saved.request.id) === true);
      assertRetired({ assert, expect }, f, saved.request.id);
    } finally {
      await f.close();
    }
  }
);
