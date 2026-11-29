/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises source extraction integrity behavior through real persistence            │
 * │ boundaries.                                                                              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies immutable, current, and exact extraction behavior.                            │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real service dependencies; never opens live user data. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import type { NoteId } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import { sql } from '@study/db';
import { ServerContext, Database, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Sources } from '#server/features/sources/index';
import { SourceStore } from '#server/features/sources/store/index';

import { archiveNoteInTransaction, attachInTransaction } from './attachments.ts';
import { currentExtractionInTransaction } from './current-extraction.ts';
import { extractionInTransaction } from './extraction.ts';

test.server.stable(
  'an unpinned published source extraction is immutable until its retained identity is released',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const source = yield* sources.createSource({
            name: 'immutable.txt',
            bytes: new TextEncoder().encode('Original'),
            projectId: null
          });
          const state = yield* sources.sourceProcessing(source.id);
          const result = yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: source.id,
              expectedRevision: 1,
              requestId: state.requestId!,
              document: {
                blocks: [plainBlock('paragraph', 'Original', { type: 'paragraph', index: 0 })],
                meta: {
                  extractor: null,
                  extractorVersion: 1,
                  provider: null,
                  durationMs: null,
                  pageCount: null,
                  refiners: [],
                  waitingFor: [],
                  corrected: false,
                  omissions: []
                }
              }
            })
          );
          const id = result.documentId;

          for (const statement of [
            sql`UPDATE blocks SET text='Forged' WHERE document_id=${id}`,
            sql`UPDATE blocks SET editing_id='forged' WHERE document_id=${id}`,
            sql`DELETE FROM blocks WHERE document_id=${id}`,
            sql`INSERT INTO blocks(document_id,ordinal,kind,editing_id,content,text,anchor) SELECT document_id,1,kind,'extra',content,text,anchor FROM blocks WHERE document_id=${id}`,
            sql`UPDATE content_snapshots SET meta='{}' WHERE id=${id}`,
            sql`DELETE FROM content_snapshots WHERE id=${id}`,
            sql`UPDATE source_extraction_revisions SET revision=revision WHERE snapshot_id=${id}`
          ])
            assert.throws(() => context.db.orm.run(statement));

          assert.strictEqual((yield* sources.currentExtraction({ id: source.id }))?.snapshotId, id);
          assert.strictEqual(yield* sources.deleteSource({ id: source.id }), true);
          assert.strictEqual(
            context.db.orm.get(sql`SELECT 1 FROM content_snapshots WHERE id=${id}`),
            undefined
          );
          expect(context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
        }).pipe(
          Effect.provide(Sources.layer),
          Effect.provide(Layer.succeed(Database, { store: context }))
        )
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'exact source extractions and note links never substitute a pending revision or author a document',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const source = yield* sources.createSource({
            name: 'exact.txt',
            bytes: new TextEncoder().encode('old'),
            projectId: null
          });
          const state = yield* sources.sourceProcessing(source.id);
          const published = yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: source.id,
              expectedRevision: 1,
              requestId: state.requestId!,
              document: {
                blocks: [
                  plainBlock('paragraph', 'Exact old extraction', { type: 'paragraph', index: 1 })
                ],
                meta: {
                  extractor: null,
                  extractorVersion: 1,
                  provider: null,
                  durationMs: null,
                  pageCount: null,
                  refiners: [],
                  waitingFor: [],
                  corrected: false,
                  omissions: []
                }
              }
            })
          );
          const exact = { sourceId: source.id, revision: 1n, snapshotId: published.documentId };

          assert.ok(
            (yield* transaction((tx) => extractionInTransaction(tx, exact))).document.blocks[0]
              .text === 'Exact old extraction'
          );
          assert.strictEqual(
            (yield* transaction((tx) => currentExtractionInTransaction(tx, source.id)))?.snapshotId,
            published.documentId
          );
          const note = context.db.orm.get<{ id: bigint }>(
            sql`INSERT INTO notes(title,title_source,created_at,updated_at) VALUES('Note','user',1,1) RETURNING id`
          )!;

          yield* transaction((tx) =>
            attachInTransaction(tx, {
              noteId: note.id as NoteId,
              sourceId: source.id
            })
          );
          yield* transaction((tx) =>
            attachInTransaction(tx, {
              noteId: note.id as NoteId,
              sourceId: source.id
            })
          );
          assert.strictEqual(
            (yield* sources.noteSources({
              noteId: note.id as NoteId,
              limit: 100
            })).length,
            1
          );
          yield* sources.replaceSource({
            id: source.id,
            expectedRevision: 1,
            name: 'exact.txt',
            bytes: new TextEncoder().encode('new')
          });
          assert.ok(
            new TextDecoder().decode(
              (yield* sources.exportRevision({ sourceId: source.id, revision: 1n })).bytes
            ) === 'old'
          );
          assert.ok(
            new TextDecoder().decode(
              (yield* sources.exportRevision({ sourceId: source.id, revision: 2n })).bytes
            ) === 'new'
          );
          const history = yield* sources.extractions({ sourceId: source.id, limit: 1 });

          expect(history.items.map((item) => [item.revision, item.snapshotId])).toStrictEqual([
            [1n, published.documentId]
          ]);
          assert.ok(history.next === null);
          assert.ok(
            (yield* Effect.flip(sources.exportRevision({ sourceId: source.id, revision: 999n })))
              .kind === 'not_found'
          );
          const links = yield* sources.noteSources({
            noteId: note.id as NoteId,
            limit: 100
          });

          assert.strictEqual(links[0].revision, 2n);
          assert.ok(links[0].pending === true);
          assert.ok(links[0].snapshotId === null);
          assert.strictEqual(yield* sources.currentExtraction({ id: source.id }), null);
          assert.ok(
            (yield* sources.extraction(exact)).document.blocks[0].text === 'Exact old extraction'
          );
          assert.ok(
            (yield* Effect.flip(sources.extraction({ ...exact, revision: 2n }))).kind ===
              'not_found'
          );
          expect(context.db.orm.get<{ n: number }>(sql`SELECT count(*) n FROM pages`)!.n).toBe(0n);
          yield* transaction((tx) =>
            archiveNoteInTransaction(tx, {
              noteId: note.id as NoteId,
              sourceId: source.id,
              archivedAt: 1n
            })
          );
          expect(
            yield* sources.noteSources({
              noteId: note.id as NoteId,
              limit: 100
            })
          ).toStrictEqual([]);
          assert.strictEqual((yield* sources.extraction(exact)).snapshotId, published.documentId);
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
