import type { SQL } from '@study/db';
import { sql } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Source history retires extraction bodies independently from original bytes and     │
 * │ in-flight corrections.                                                                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies unchanged original bytes survive obsolete extraction pruning while current    │
 * │   and in-flight correction roots remain usable.                                          │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real service dependencies; never opens live user data. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { Sources } from '#server/features/sources/index';
import {
  sourceCorrectionWorkflow,
  sourceCorrectionHandler
} from '#server/features/sources/workflows/index';
import { processSource } from '#testing/material-history';
import { assertScrubbed } from '#testing/note-deletion';
import type { PageTransformFixture } from '#testing/page-transform';
import { pageTransformFixture } from '#testing/page-transform';
import { admitTestExecution, executeAdmitted } from '#testing/workflow-admission';
import { decodedEvents } from '#testing/workflow-engine';

function count(f: PageTransformFixture, query: SQL) {
  return f.context.db.orm.get<{ n: bigint }>(query)?.n;
}

test.server.stable(
  'unchanged original bytes survive obsolete extraction pruning while current and in-flight correction roots remain usable',
  async ({ databases, onTestFinished, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const f = await pageTransformFixture(databases);

    onTestFinished(() => f.close());
    const mentions = (table: 'cluster_replies' | 'workflow_events', text: string) =>
      count(f, sql`SELECT count(*) n FROM ${sql.raw(table)} WHERE instr(payload,${text})>0`);
    const bytes = new TextEncoder().encode('Original source evidence');
    let sources = await f.use(Sources);
    const source = await sources.createSource({ name: 'corrections.txt', bytes, projectId: null });
    const first = await processSource(f, assert);
    const corrected: Awaited<ReturnType<typeof processSource>>[] = [];

    for (const after of ['First corrected evidence', 'Current corrected evidence']) {
      const before = await sources.sourceDocument(source.id);

      await sources.correctBlock({
        id: source.id,
        documentId: before.id,
        ordinal: 0,
        before: before.document.blocks[0]!.text,
        after
      });
      assert.strictEqual((await sources.sourceProcessing(source.id)).revision, 1);
      assert.strictEqual(
        (await sources.extraction({ sourceId: source.id, revision: 1n, snapshotId: before.id }))
          .document.blocks[0]?.text,
        before.document.blocks[0]?.text
      );
      corrected.push(await processSource(f, assert, true));
    }

    const correctionEvents = decodedEvents(f.context, 'SourceCorrectionRequested');
    const current = corrected[1]!.documentId;

    await sources.correctBlock({
      id: source.id,
      documentId: current,
      ordinal: 0,
      before: 'Current corrected evidence',
      after: 'Pending correction completes'
    });
    const scope = { sourceId: source.id, keepLatest: 1 };
    // Retirement scrubs official cluster replies, so it runs beside the workflow engine.
    const retire = (token: string) =>
      f.runEngine(Effect.flatMap(Sources, (s) => s.retireHistory({ ...scope, token })));
    const preview = await sources.previewHistory(scope);

    expect(preview.candidates.map((item) => item.snapshotId)).toStrictEqual([
      first.documentId,
      corrected[0]!.documentId
    ]);
    expect(preview.blockedSnapshotIds).toStrictEqual([]);
    f.context.db.exec(
      "CREATE TRIGGER reject_private_source_retirement BEFORE INSERT ON workflow_events WHEN NEW.type='SourceHistoryPruned' BEGIN SELECT RAISE(ABORT,'injected rollback'); END"
    );
    await expect(retire(preview.token)).rejects.toBeDefined();
    assert.strictEqual(mentions('cluster_replies', 'First corrected evidence'), 1n);
    assert.ok(
      await sources.extraction({
        sourceId: source.id,
        revision: 1n,
        snapshotId: corrected[0]!.documentId
      })
    );
    f.context.db.exec('DROP TRIGGER reject_private_source_retirement');
    await retire(preview.token);
    assert.strictEqual(mentions('cluster_replies', 'First corrected evidence'), 0n);
    assert.strictEqual(mentions('workflow_events', 'First corrected evidence'), 0n);
    assert.strictEqual(
      count(
        f,
        sql`SELECT count(*) n FROM workflow_executions WHERE instr(payload,'First corrected evidence')>0 OR instr(result,'First corrected evidence')>0`
      ),
      0n
    );
    assertScrubbed(f, assert, 'First corrected evidence', false);
    const currentEvent = correctionEvents.at(-1)!;

    assert.strictEqual(
      count(
        f,
        sql`SELECT count(*) n FROM workflow_retired_correlations WHERE correlation_id=${currentEvent.correlationId} AND event_type='SourceIndexed'`
      ),
      0n
    );
    assert.ok(
      f.context.db.orm.get(
        sql`SELECT 1 FROM workflow_events WHERE correlation_id=${currentEvent.correlationId} AND type='SourceIndexed' AND payload!='{}'`
      )
    );
    assert.strictEqual(mentions('cluster_replies', 'Current corrected evidence'), 0n);

    for (const snapshotId of [first.documentId, corrected[0]!.documentId])
      await expect(
        sources.extraction({ sourceId: source.id, revision: 1n, snapshotId })
      ).rejects.toMatchObject({ kind: 'not_found' });

    assert.ok(
      (await sources.extraction({ sourceId: source.id, revision: 1n, snapshotId: current }))
        .document.blocks[0]?.text === 'Current corrected evidence'
    );
    expect(
      (await sources.exportRevision({ sourceId: source.id, revision: 1n })).bytes
    ).toStrictEqual(bytes);
    await f.reopen();

    for (const event of correctionEvents) {
      const executionId = `retired-replay/${event.eventId}`;
      const retired = f.context.db.orm.get(sql`
        SELECT 1 FROM workflow_retired_correlations
        WHERE correlation_id=${event.correlationId} AND event_type=${event.type}
      `);

      if (retired) {
        expect(() =>
          admitTestExecution(f.context, sourceCorrectionWorkflow, executionId, { event })
        ).toThrowError(
          expect.objectContaining({
            kind: 'cancelled',
            message: 'Workflow correlation has been retired'
          })
        );
        continue;
      }

      await expect(
        f.runEngine(
          Effect.gen(function* () {
            yield* (yield* WorkflowEngine.WorkflowEngine).register(
              sourceCorrectionWorkflow,
              sourceCorrectionHandler
            );

            return yield* executeAdmitted(sourceCorrectionWorkflow, executionId, { event });
          })
        )
      ).rejects.toMatchObject({ kind: 'not_found' });
    }

    const pending = await processSource(f, assert, true);

    assert.notStrictEqual(pending.documentId, current);
    sources = await f.use(Sources);
    const currentText = async () =>
      (await sources.currentExtraction({ id: source.id }))?.document.blocks[0]?.text;

    expect(
      (await sources.extractions({ sourceId: source.id, limit: 10 })).items.map(
        (item) => item.snapshotId
      )
    ).toStrictEqual([pending.documentId, current]);
    assert.ok((await currentText()) === 'Pending correction completes');
    expect(
      (await sources.exportRevision({ sourceId: source.id, revision: 1n })).bytes
    ).toStrictEqual(bytes);
    // Retiring a correction input must keep its retained output's ownership identity.
    await retire((await sources.previewHistory(scope)).token);
    assertScrubbed(f, assert, 'Current corrected evidence', false);
    assert.ok((await currentText()) === 'Pending correction completes');
    assert.strictEqual(count(f, sql`SELECT count(*) n FROM materials`), 0n);
    assert.strictEqual(count(f, sql`SELECT count(*) n FROM pages`), 0n);
    assert.strictEqual(
      count(f, sql`SELECT count(*) n FROM source_snapshots WHERE source_id=${source.id}`),
      1n
    );
    expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);
