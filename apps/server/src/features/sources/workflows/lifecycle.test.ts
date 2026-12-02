import { sql } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises source lifecycle behavior through real persistence boundaries.           │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies native source ingestion, correction and reprocessing retain independent exact │
 * │   history across reopen without projections.                                             │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real service dependencies; never opens live user data. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { Learning } from '#server/features/learning/index';
import { Materials } from '#server/features/materials/index';
import { Projects } from '#server/features/projects/index';
import { Sources } from '#server/features/sources/index';
import { pageTransformFixture } from '#testing/page-transform';
import type { PageTransformFixture } from '#testing/page-transform';
import { executeAdmitted } from '#testing/workflow-admission';
import { decodedEvents } from '#testing/workflow-engine';

import {
  sourceIngestionWorkflow,
  sourceIngestionHandler,
  sourceCorrectionWorkflow,
  sourceCorrectionHandler
} from './index.ts';

const count = (f: PageTransformFixture, table: string) =>
  f.context.db.orm.get(sql.raw(`SELECT count(*) n FROM ${table}`))?.n;

test.server.stable(
  'native source ingestion, correction and reprocessing retain independent exact history across reopen without projections',
  async ({ databases, onTestFinished, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const f = await pageTransformFixture(databases);

    onTestFinished(() => f.close());
    const event = (requestId: string | null) => {
      const found = decodedEvents(f.context).findLast(
        (e) =>
          (e.type === 'SourceProcessingRequested' || e.type === 'SourceCorrectionRequested') &&
          e.correlationId === requestId
      );

      assert.ok(
        found?.type === 'SourceProcessingRequested' || found?.type === 'SourceCorrectionRequested'
      );

      return found;
    };
    const execute = (request: ReturnType<typeof event>, executionId: string) =>
      f.runEngine(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.register(sourceIngestionWorkflow, sourceIngestionHandler);
          yield* engine.register(sourceCorrectionWorkflow, sourceCorrectionHandler);

          return request.type === 'SourceProcessingRequested'
            ? yield* executeAdmitted(sourceIngestionWorkflow, executionId, { event: request })
            : yield* executeAdmitted(sourceCorrectionWorkflow, executionId, { event: request });
        })
      );
    const projects = await f.use(Projects);
    let sources = await f.use(Sources);
    const project = await projects.createProject({ name: 'Original' });
    const other = await projects.createProject({ name: 'Destination' });
    const source = await sources.createSource({
      projectId: project.id,
      name: 'notes.txt',
      bytes: new TextEncoder().encode('Hello')
    });
    const processing = await sources.sourceProcessing(source.id);

    assert.ok(processing.requestId);
    const initial = event(processing.requestId);

    f.context.db.exec(
      "CREATE TRIGGER reject_indexed BEFORE INSERT ON workflow_events WHEN NEW.type='SourceIndexed' BEGIN SELECT RAISE(ABORT,'injected publication failure'); END"
    );
    await expect(execute(initial, 'rollback-ingestion')).rejects.toSatisfy(() => true);
    assert.strictEqual(count(f, 'source_extraction_revisions'), 0n);
    assert.strictEqual(count(f, 'content_snapshots'), 0n);
    f.context.db.exec('DROP TRIGGER reject_indexed');
    const first = await execute(initial, 'first-ingestion');

    assert.strictEqual(await execute(initial, 'first-ingestion'), first);
    assert.strictEqual(count(f, 'materials'), 0n);
    assert.strictEqual(count(f, 'pages'), 0n);
    assert.throws(() =>
      f.context.db.orm.run(sql`UPDATE blocks SET text='tampered' WHERE document_id=${first}`)
    );
    await f.reopen();
    sources = await f.use(Sources);
    assert.strictEqual(await execute(initial, 'first-ingestion'), first);
    const materials = await f.use(Materials);
    const input = { kind: 'source' as const, sourceId: source.id, revision: 1n, snapshotId: first };
    const request = await materials.requestMaterialGeneration({
      projectId: project.id,
      title: 'Pinned generation',
      kind: 'flashcards',
      inputs: [input]
    });

    await f.run(
      Effect.flatMap(Learning, (learning) =>
        learning
          .startPractice({ projectId: project.id, inputs: [input] })
          .pipe(Effect.andThen(learning.stopPractice({ projectId: project.id })))
      ).pipe(Effect.provide(Learning.layer))
    );
    const body = await sources.extraction(input);
    const correcting = await sources.correctBlock({
      id: source.id,
      documentId: first,
      ordinal: 0,
      before: body.document.blocks[0]!.text,
      after: 'Corrected'
    });

    assert.ok(correcting.requestId);
    assert.strictEqual(await sources.currentExtraction({ id: source.id }), null);
    assert.ok((await sources.extraction(input)).document.blocks[0]?.text === 'Hello');
    expect((await materials.materialGeneration({ requestId: request.id })).inputs).toStrictEqual([
      input
    ]);
    const correction = event(correcting.requestId);

    await expect(execute(initial, 'stale-ingestion')).rejects.toSatisfy(() => true);
    const corrected = await execute(correction, 'correction');

    assert.notStrictEqual(corrected, first);
    await sources.setSourceProject({ id: source.id, projectId: null });
    const requested = await sources.requestSourceProcessing({ id: source.id, expectedRevision: 1 });

    assert.ok(requested.requestId);
    const fresh = event(requested.requestId);
    const reprocessed = await execute(fresh, 'reprocessed');

    assert.notStrictEqual(reprocessed, corrected);
    assert.ok((await sources.source(source.id)).projectId === null);
    await sources.setSourceProject({ id: source.id, projectId: other.id });
    assert.strictEqual((await sources.source(source.id)).projectId, other.id);
    await f.reopen();
    sources = await f.use(Sources);
    await execute(fresh, 'reprocessed');
    assert.strictEqual((await sources.source(source.id)).projectId, other.id);
    const replacing = await sources.replaceSource({
      id: source.id,
      expectedRevision: 1,
      name: 'replacement.txt',
      bytes: new TextEncoder().encode('Replacement')
    });

    assert.ok(replacing.requestId);
    const replaced = await execute(event(replacing.requestId), 'replacement');

    assert.notStrictEqual(replaced, reprocessed);
    const history = await sources.extractions({ sourceId: source.id, limit: 10 });
    const exported = async (revision: bigint) =>
      new TextDecoder().decode(
        (await sources.exportRevision({ sourceId: source.id, revision })).bytes
      );

    assert.strictEqual(history.items.length, 4);
    expect(new Set(history.items.map((item) => item.snapshotId))).toStrictEqual(
      new Set([first, corrected, reprocessed, replaced])
    );
    assert.ok(
      (await sources.extraction({ sourceId: source.id, revision: 1n, snapshotId: corrected }))
        .document.blocks[0]?.text === 'Corrected'
    );
    assert.ok((await exported(1n)) === 'Hello');
    assert.ok((await exported(2n)) === 'Replacement');
    await (await f.use(Projects)).deleteProject({ id: other.id });
    assert.ok((await sources.source(source.id)).projectId === null);
    assert.strictEqual((await sources.currentExtraction({ id: source.id }))?.snapshotId, replaced);
    assert.strictEqual(count(f, 'materials'), 0n);
    assert.strictEqual(count(f, 'pages'), 0n);
    expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable(
  'unsupported native extraction keeps the original bytes and creates no fake source material',
  async ({ databases, onTestFinished, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const f = await pageTransformFixture(databases);

    onTestFinished(() => f.close());
    const sources = await f.use(Sources);
    const bytes = new Uint8Array([0, 255, 0, 255]);
    const source = await sources.createSource({ name: 'unsupported.bin', bytes, projectId: null });
    const { requestId } = await sources.sourceProcessing(source.id);

    assert.ok(requestId);
    await f.runEngine(
      Effect.gen(function* () {
        yield* (yield* WorkflowEngine.WorkflowEngine).register(
          sourceIngestionWorkflow,
          sourceIngestionHandler
        );
        yield* Effect.flip(
          executeAdmitted(sourceIngestionWorkflow, 'unsupported', {
            event: {
              type: 'SourceProcessingRequested',
              sourceId: source.id,
              requestId,
              inputVersion: 1,
              eventId: 'unsupported',
              correlationId: requestId,
              causationId: null,
              depth: 0
            }
          })
        );
      })
    );
    assert.strictEqual(await sources.currentExtraction({ id: source.id }), null);
    expect(
      (await sources.exportRevision({ sourceId: source.id, revision: 1n })).bytes
    ).toStrictEqual(bytes);
    assert.ok(
      f.context.db.orm.get(sql`SELECT 1 FROM workflow_events WHERE type='SourceProcessingFailed'`)
    );
    assert.strictEqual(count(f, 'materials'), 0n);
    assert.strictEqual(count(f, 'pages'), 0n);
  }
);
