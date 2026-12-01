/**
 * @file Generated learning deletion fences replay, releases exact authored evidence and never
 * reassigns cleanup ownership.
 */
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { workflowStore } from '@study/server';
import { test } from '@study/testing';

import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import {
  acceptMaterialDeletion,
  cleanupMaterial,
  learningGeneration,
  queueLearningGeneration
} from '#testing/material-deletion';
import { assertScrubbed } from '#testing/note-deletion';
import { pageTransformFixture } from '#testing/page-transform';

test.server.stable(
  'generated learning deletion fences replay, releases exact authored evidence and never reassigns cleanup ownership',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const f = await pageTransformFixture(databases);

    try {
      const saved = await learningGeneration(f, assert);
      const event = f.event(saved.request.id);

      queueLearningGeneration(f);
      const versionId = await f.execute(event, 'completed-generation');
      const m = await f.use(Materials);
      const docs = await f.use(Pages);
      const output = await m.materialVersion({ id: versionId });

      expect(output.inputs).toStrictEqual([{ kind: 'page', versionId: saved.input.version.id }]);
      const blocked = await docs.previewDeletion({ id: saved.input.id });

      expect(blocked.blockedVersionIds).toStrictEqual([saved.input.version.id]);
      await expect(
        docs.delete({ pageId: saved.input.id, token: blocked.token })
      ).rejects.toMatchObject({ kind: 'invalid_input' });
      const accepted = await acceptMaterialDeletion(f, output.material_id);
      const owner = f.context.db.orm
        .select()
        .from(s.material_deletion_requests)
        .where(eq(s.material_deletion_requests.request_id, saved.request.id))
        .get();

      assert.ok(owner);
      assert.strictEqual(owner.deletion_id, output.material_id);
      assert.ok(owner.kind === 'generation');
      f.context.db.exec(
        "CREATE TRIGGER reject_generation_cleanup BEFORE DELETE ON material_flashcard_versions BEGIN SELECT RAISE(ABORT,'injected'); END"
      );
      await expect(cleanupMaterial(f, output.material_id, assert)).rejects.toSatisfy(() => true);
      assert.ok((await m.deletion({ materialId: output.material_id })).status === 'failed');
      await expect(m.materialVersion({ id: versionId })).rejects.toMatchObject({
        kind: 'not_found'
      });
      expect(
        f.context.db.orm
          .select()
          .from(s.material_deletion_requests)
          .where(eq(s.material_deletion_requests.request_id, saved.request.id))
          .get()
      ).toStrictEqual(owner);
      f.context.db.exec('DROP TRIGGER reject_generation_cleanup');
      await f.reopen();
      await (await f.use(Materials)).retryDeletion({ materialId: output.material_id });
      await cleanupMaterial(f, output.material_id, assert);
      await f.reopen();
      const retired = f.context.db.orm
        .select()
        .from(s.material_generation_requests)
        .where(eq(s.material_generation_requests.id, saved.request.id))
        .get();

      assert.ok(retired);
      assert.ok(retired.payload === '{}');
      assert.ok(retired.cancelled === true);
      assert.ok(retired.result_version_id === null);
      assert.ok(retired.result_hash === null);
      assertScrubbed(f, assert, 'HISTORY_PRIVATE_GENERATION');
      assertScrubbed(f, assert, 'GENERATED_HISTORICAL_BODY');
      const native = workflowStore(f.context).execution('completed-generation');

      assert.ok(native?.status === 'completed');
      assert.ok(native.payload === '{}');
      assert.ok(native.result === null);
      assert.ok(
        f.context.db.orm
          .select()
          .from(s.workflow_retired_correlations)
          .all()
          .some(
            (row) =>
              row.correlation_id === saved.request.id &&
              row.event_type === 'MaterialGenerationRequested'
          )
      );
      const calls = f.bodies.length;

      await expect(f.execute(event, 'replay-retired-generation')).rejects.toSatisfy(() => true);
      assert.strictEqual(f.bodies.length, calls);
      const reopened = await f.use(Materials);
      const pages = await f.use(Pages);

      assert.strictEqual(
        (await reopened.deletion({ materialId: output.material_id })).operationId,
        accepted.operationId
      );
      await expect(
        reopened.materialGeneration({ requestId: saved.request.id, verifyOnly: true })
      ).rejects.toMatchObject({ kind: 'not_found' });
      const released = await pages.previewDeletion({ id: saved.input.id });

      expect(released.blockedVersionIds).toStrictEqual([]);
      await pages.delete({ pageId: saved.input.id, token: released.token });
      await f.reopen();
      expect(
        f.context.db.orm
          .select()
          .from(s.material_generation_requests)
          .where(eq(s.material_generation_requests.id, saved.request.id))
          .get()
      ).toStrictEqual(retired);
      expect(
        f.context.db.orm
          .select()
          .from(s.material_deletion_requests)
          .where(eq(s.material_deletion_requests.request_id, saved.request.id))
          .get()
      ).toStrictEqual(owner);
      expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
    } finally {
      await f.close();
    }
  }
);
