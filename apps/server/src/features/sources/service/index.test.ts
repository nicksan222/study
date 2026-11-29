/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies source lifecycle, processing, export, correction, and project assignment  │
 * │ behavior through the feature service.                                                    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises sources service persists requests and pages, and rolls back invalid          │
 * │   requests.                                                                              │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { projectIdSchema } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { correctBlockText, plainBlock } from '@study/contracts';
import { sql } from '@study/db';
import { ServerContext, Database, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Pages } from '#server/features/pages/index';
import { SourceStore } from '#server/features/sources/store/index';
import { deletionDocument } from '#testing/material-deletion';
import { createUnregisteredSource } from '#testing/source';
import { withTestAdmission } from '#testing/workflow-admission';

import { Sources } from './index.ts';

test.server.stable(
  'a failed event insertion rolls back source creation',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      const existing = await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;

          return yield* sources.createSource({
            name: 'before.txt',
            bytes: new Uint8Array([1]),
            projectId: null
          });
        }).pipe(Effect.provide(layer))
      );
      const before = context.db.orm.get(
        sql`SELECT request_id FROM source_processing WHERE source_id = ${existing.id}`
      );

      context.db.orm.run(
        sql`CREATE TRIGGER reject_source_event BEFORE INSERT ON workflow_events BEGIN SELECT RAISE(ABORT, 'rejected'); END`
      );
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;

          yield* Effect.flip(
            sources.createSource({ name: 'test.txt', bytes: new Uint8Array([1]), projectId: null })
          );
          yield* Effect.flip(
            sources.requestSourceProcessing({ id: existing.id, expectedRevision: 1 })
          );
          yield* Effect.flip(
            sources.replaceSource({
              id: existing.id,
              expectedRevision: 1,
              name: 'new.pdf',
              bytes: new Uint8Array([2])
            })
          );
          assert.ok((yield* sources.source(existing.id)).name === 'before.txt');
          assert.strictEqual((yield* sources.sourceProcessing(existing.id)).revision, 1);
          assert.strictEqual(context.db.orm.all(sql`SELECT * FROM source_snapshots`).length, 1);
        }).pipe(Effect.provide(layer))
      );
      assert.strictEqual(context.db.orm.all(sql`SELECT * FROM sources`).length, 1);
      assert.strictEqual(context.db.orm.all(sql`SELECT * FROM source_processing`).length, 1);
      expect(
        context.db.orm.get(
          sql`SELECT request_id FROM source_processing WHERE source_id = ${existing.id}`
        )
      ).toStrictEqual(before);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'publication requires a real active workflow grant',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );
    const { Activity, Workflow, WorkflowEngine } = await import('effect/workflow');
    const { Schema } = await import('effect');
    const { withPublicationGuard } = await import('@study/server');
    const { workflowEngineLayer } = await import('@study/server');
    const document = {
      blocks: [plainBlock('paragraph' as const, 'hello', { type: 'page' as const, page: 1 })],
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
    };

    try {
      context.db.orm.run(
        sql`INSERT INTO projects (id, name, created_at, updated_at) VALUES (1, 'Project', 1, 1)`
      );

      function* verifyActiveWorkflowGrant({
        assert: assertions,
        expect
      }: Pick<test.server.Context, 'assert' | 'expect'>) {
        const assert: test.Assert = assertions;

        const sources = yield* Sources;
        const source = yield* sources.createSource({
          name: 'test.txt',
          bytes: new Uint8Array([1]),
          projectId: 1n as ProjectId
        });
        const state = yield* sources.sourceProcessing(source.id);
        const input = {
          event: {
            type: 'SourceProcessingRequested' as const,
            sourceId: source.id,
            inputVersion: state.revision,
            requestId: state.requestId!,
            eventId: 'publication-request-event',
            causationId: null,
            correlationId: 'publication-correlation',
            depth: 2
          },
          document
        };
        const denied = yield* Effect.flip(
          withPublicationGuard(context, sources.publishSourceDocument(input))
        );

        assert.ok(denied.kind === 'internal');
        assert.strictEqual(context.db.orm.all(sql`SELECT * FROM content_snapshots`).length, 0);
        const workflow = Workflow.make('source-publication-test', {
          payload: { id: Schema.String },
          idempotencyKey: ({ id }) => id
        });
        const engine = yield* WorkflowEngine.WorkflowEngine;
        const activity = Activity.make({
          name: 'publish-source',
          execute: withPublicationGuard(context, sources.publishSourceDocument(input)).pipe(
            Effect.orDie
          )
        });

        function runWorkflow() {
          return Effect.gen(function* () {
            yield* Activity.make({
              name: 'reject-source-event',
              execute: withPublicationGuard(
                context,
                Effect.gen(function* () {
                  context.db.orm.run(
                    sql`CREATE TRIGGER reject_index_event BEFORE INSERT ON workflow_events WHEN NEW.type = 'SourceIndexed' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
                  );
                  yield* Effect.flip(sources.publishSourceDocument(input));
                  assert.strictEqual(
                    context.db.orm.all(sql`SELECT * FROM content_snapshots`).length,
                    0
                  );
                  assert.strictEqual(context.db.orm.all(sql`SELECT * FROM chunks`).length, 0);
                  assert.strictEqual(
                    context.db.orm.all(sql`SELECT * FROM chunks_fts WHERE chunks_fts MATCH 'hello'`)
                      .length,
                    0
                  );
                  context.db.orm.run(sql`DROP TRIGGER reject_index_event`);
                })
              ).pipe(Effect.orDie)
            });
            const first = yield* activity;
            const replayed = yield* Activity.make({
              name: 'publish-after-missing-checkpoint',
              execute: withPublicationGuard(context, sources.publishSourceDocument(input)).pipe(
                Effect.orDie
              )
            });

            assert.strictEqual(replayed, first);
            const previousDocumentId = (yield* sources.sourceProcessing(source.id)).documentId;
            const replacement = yield* sources.replaceSource({
              id: source.id,
              expectedRevision: 1,
              name: '  image.png  ',
              bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
            });

            assert.strictEqual(replacement.revision, 2);
            assert.strictEqual(replacement.documentId, previousDocumentId);
            expect((yield* sources.sourceDocument(source.id)).document).toStrictEqual(document);
            assert.ok(
              (yield* sources.sourceSnapshot({ id: source.id, revision: 1 })).kind === 'text'
            );
            assert.ok(
              (yield* sources.sourceSnapshot({ id: source.id, revision: 2 })).mime === 'image/png'
            );
            assert.ok((yield* sources.source(source.id)).name === 'image.png');
            assert.ok(
              (yield* Effect.flip(
                sources.replaceSource({
                  id: source.id,
                  expectedRevision: 1,
                  name: 'stale.txt',
                  bytes: new Uint8Array([1])
                })
              )).kind === 'invalid_input'
            );
            assert.ok((yield* sources.source(source.id)).name === 'image.png');
            yield* Activity.make({
              name: 'stale-publication',
              execute: withPublicationGuard(
                context,
                Effect.gen(function* () {
                  assert.ok(
                    (yield* Effect.flip(sources.publishSourceDocument(input))).kind ===
                      'invalid_input'
                  );
                })
              ).pipe(Effect.orDie)
            });
            const replacementInput = {
              event: { ...input.event, inputVersion: 2, requestId: replacement.requestId! },
              document
            };

            yield* Activity.make({
              name: 'replacement-publication',
              execute: withPublicationGuard(
                context,
                sources.publishSourceDocument(replacementInput)
              ).pipe(Effect.orDie)
            });
          }).pipe(Effect.orDie);
        }

        yield* engine.register(workflow, () => runWorkflow());
        yield* withTestAdmission(
          context,
          workflow,
          'source-publication-test',
          { id: 'one' },
          engine.execute(workflow, {
            executionId: 'source-publication-test',
            payload: { id: 'one' }
          })
        );
        assert.notStrictEqual((yield* sources.sourceProcessing(source.id)).documentId, null);
        const hits = context.db.orm.all(
          sql`SELECT c.text, c.anchor, c.first_block, c.last_block FROM chunks_fts JOIN chunks c ON c.id = chunks_fts.rowid WHERE chunks_fts MATCH 'hello'`
        );

        expect(yield* sources.sourceDocument(source.id)).toStrictEqual({
          id: (yield* sources.sourceProcessing(source.id)).documentId,
          document
        });
        const indexed = context.db.orm.all(
          sql`SELECT causation_id, correlation_id, depth FROM workflow_events WHERE type = 'SourceIndexed'`
        )[0]!;

        assert.strictEqual(indexed.causation_id, input.event.eventId);
        assert.strictEqual(indexed.correlation_id, input.event.correlationId);
        assert.strictEqual(indexed.depth, 3n);
        assert.strictEqual(hits.length, 2);
        assert.ok(hits[0]!.text === 'hello');
        expect(JSON.parse(hits[0]!.anchor as string)).toStrictEqual({ type: 'page', page: 1 });
        assert.strictEqual(hits[0]!.first_block, 0n);
        assert.strictEqual(hits[0]!.last_block, 0n);
        assert.strictEqual(context.db.orm.all(sql`SELECT * FROM chunks`).length, 2);
        assert.strictEqual(context.db.orm.all(sql`SELECT * FROM content_snapshots`).length, 2);
        assert.strictEqual(
          context.db.orm.all(sql`SELECT * FROM workflow_events WHERE type = 'SourceIndexed'`)
            .length,
          2
        );
      }

      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(() => verifyActiveWorkflowGrant({ assert, expect })).pipe(
            Effect.provide(layer),
            Effect.provide(workflowEngineLayer(context))
          )
        )
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'replacement fences stale publication and search follows the current source project',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );
    const document = {
      blocks: [
        plainBlock('paragraph' as const, '   ', { type: 'page' as const, page: 1 }),
        plainBlock('paragraph' as const, 'firstword', { type: 'page' as const, page: 2 })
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
    };
    const search = (word: string, project: bigint) =>
      context.db.orm.all(
        sql`SELECT c.text FROM chunks_fts JOIN chunks c ON c.id = chunks_fts.rowid JOIN content_snapshots d ON d.id = c.document_id JOIN sources s ON s.id = d.source_id WHERE chunks_fts MATCH ${word} AND d.id = (SELECT MAX(latest.id) FROM content_snapshots latest WHERE latest.source_id = d.source_id) AND s.project_id = ${project}`
      );

    try {
      context.db.orm.run(
        sql`INSERT INTO projects (id, name, created_at, updated_at) VALUES (1, 'One', 1, 1), (2, 'Two', 1, 1)`
      );
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const source = yield* sources.createSource({
            name: 'a.txt',
            bytes: new Uint8Array([1]),
            projectId: 1n as ProjectId
          });
          const state = yield* sources.sourceProcessing(source.id);
          const first = {
            id: source.id,
            expectedRevision: 1,
            requestId: state.requestId!,
            document
          };

          const firstDocumentId = yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument(first)
          ).pipe(Effect.provideService(Database, { store: context }));
          const documentKey = {
            id: firstDocumentId.documentId,
            sourceId: source.id,
            projectId: 1n as ProjectId
          };

          expect((yield* sources.document(documentKey)).document).toStrictEqual(document);
          assert.ok(
            (yield* Effect.flip(sources.document({ ...documentKey, projectId: 2n as ProjectId })))
              .kind === 'not_found'
          );
          assert.strictEqual(search('firstword', 1n).length, 1);
          const rows = context.db.orm.all(sql`SELECT first_block, last_block, anchor FROM chunks`);

          assert.strictEqual(rows.length, 1);
          assert.strictEqual(rows[0]!.first_block, 1n);
          expect(JSON.parse(rows[0]!.anchor as string)).toStrictEqual({ type: 'page', page: 2 });
          yield* transaction((tx) =>
            tx.store(SourceStore).replaceSourceInput({
              id: source.id,
              expectedRevision: 1,
              requestId: 'replacement',
              bytes: new Uint8Array([2])
            })
          ).pipe(Effect.provideService(Database, { store: context }));
          assert.ok(
            (yield* Effect.flip(
              transaction((tx) => tx.store(SourceStore).publishSourceDocument(first)).pipe(
                Effect.provideService(Database, { store: context })
              )
            )).kind === 'invalid_input'
          );
          assert.strictEqual(context.db.orm.all(sql`SELECT * FROM content_snapshots`).length, 1);
          const replacement = {
            ...document,
            blocks: [
              plainBlock('paragraph' as const, 'secondword', { type: 'page' as const, page: 3 })
            ]
          };

          yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: source.id,
              expectedRevision: 2,
              requestId: 'replacement',
              document: replacement
            })
          ).pipe(Effect.provideService(Database, { store: context }));
          expect((yield* sources.sourceDocument(source.id)).document).toStrictEqual(replacement);
          expect((yield* sources.document(documentKey)).document).toStrictEqual(document);
          assert.strictEqual(search('firstword', 1n).length, 0);
          assert.strictEqual(search('secondword', 1n).length, 1);
          context.db.orm.run(sql`UPDATE sources SET project_id = 2 WHERE id = ${source.id}`);
          assert.strictEqual(search('secondword', 1n).length, 0);
          assert.strictEqual(search('secondword', 2n).length, 1);
          context.db.orm.run(sql`DELETE FROM projects WHERE id = 2`);
          assert.strictEqual(search('secondword', 2n).length, 0);
          assert.strictEqual(
            context.db.orm.all(sql`SELECT * FROM chunks_fts WHERE chunks_fts MATCH 'secondword'`)
              .length,
            1
          );
          expect((yield* sources.sourceDocument(source.id)).document).toStrictEqual(replacement);
          const unassigned = yield* sources.createSource({
            name: 'unassigned.txt',
            bytes: new Uint8Array([1]),
            projectId: null
          });
          const unassignedState = yield* sources.sourceProcessing(unassigned.id);

          yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: unassigned.id,
              expectedRevision: 1,
              requestId: unassignedState.requestId!,
              document
            })
          ).pipe(Effect.provideService(Database, { store: context }));
          expect((yield* sources.sourceDocument(unassigned.id)).document).toStrictEqual(document);
          assert.strictEqual(
            context.db.orm.all(sql`SELECT * FROM chunks_fts WHERE chunks_fts MATCH 'firstword'`)
              .length,
            2
          );
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'deleting a pending source fences publication and removes indexed content',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );
    const { Activity, Workflow, WorkflowEngine } = await import('effect/workflow');
    const { Schema } = await import('effect');
    const { withPublicationGuard } = await import('@study/server');
    const { workflowEngineLayer } = await import('@study/server');
    const document = {
      blocks: [plainBlock('paragraph' as const, 'fencedword', { type: 'page' as const, page: 1 })],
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
    };

    try {
      function* verifyDeletedSourceFencing({
        assert: assertions
      }: Pick<test.server.Context, 'assert'>) {
        const assert: test.Assert = assertions;

        const sources = yield* Sources;
        const source = yield* createUnregisteredSource({
          name: 'test.txt',
          bytes: new Uint8Array([1]),
          projectId: null
        });
        const state = yield* sources.sourceProcessing(source.id);
        const event = {
          type: 'SourceProcessingRequested' as const,
          sourceId: source.id,
          inputVersion: 1,
          requestId: state.requestId!,
          eventId: 'event',
          causationId: null,
          correlationId: 'correlation',
          depth: 0
        };
        const workflow = Workflow.make('source-delete-test', {
          payload: { id: Schema.String },
          idempotencyKey: ({ id }) => id
        });
        const engine = yield* WorkflowEngine.WorkflowEngine;

        function runWorkflow({ assert: assertions }: Pick<test.server.Context, 'assert'>) {
          const assert: test.Assert = assertions;

          return Effect.gen(function* () {
            yield* Activity.make({
              name: 'publish',
              execute: withPublicationGuard(
                context,
                sources.publishSourceDocument({ event, document })
              ).pipe(Effect.orDie)
            });
            const pending = yield* sources.requestSourceProcessing({
              id: source.id,
              expectedRevision: 1
            });

            assert.strictEqual(yield* sources.deleteSource({ id: source.id }), true);
            assert.strictEqual(yield* sources.deleteSource({ id: source.id }), false);
            yield* Activity.make({
              name: 'publish-deleted',
              execute: withPublicationGuard(
                context,
                Effect.gen(function* () {
                  assert.ok(
                    (yield* Effect.flip(
                      sources.publishSourceDocument({
                        event: { ...event, requestId: pending.requestId! },
                        document
                      })
                    )).kind === 'not_found'
                  );
                })
              ).pipe(Effect.orDie)
            });
          }).pipe(Effect.orDie);
        }

        yield* engine.register(workflow, () => runWorkflow({ assert }));
        yield* withTestAdmission(
          context,
          workflow,
          'source-delete-test',
          { id: 'one' },
          engine.execute(workflow, {
            executionId: 'source-delete-test',
            payload: { id: 'one' }
          })
        );
        assert.strictEqual(
          context.db.orm.all(sql`SELECT * FROM chunks_fts WHERE chunks_fts MATCH 'fencedword'`)
            .length,
          0
        );

        for (const table of [
          'sources',
          'source_blobs',
          'source_snapshots',
          'source_processing',
          'content_snapshots',
          'blocks',
          'chunks'
        ]) {
          assert.strictEqual(context.db.orm.all(sql.raw(`SELECT * FROM ${table}`)).length, 0);
        }
      }

      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(() => verifyDeletedSourceFencing({ assert })).pipe(
            Effect.provide(layer),
            Effect.provide(workflowEngineLayer(context))
          )
        )
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'uploads remain Sources and only an explicit authored copy pins source history, even when archived',
  async ({ databases, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Layer.mergeAll(Sources.layer, Pages.layer).pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      context.db.orm.run(
        sql`INSERT INTO projects(id,name,created_at,updated_at) VALUES(1,'Project',1,1)`
      );
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const documents = yield* Pages;
          const source = yield* sources.createSource({
            name: 'test.txt',
            bytes: new TextEncoder().encode('Evidence'),
            projectId: projectIdSchema.make(1n)
          });

          assert.strictEqual(
            context.db.orm.get<{ n: bigint }>(sql`SELECT count(*) n FROM materials`)!.n,
            0n
          );
          assert.strictEqual(
            context.db.orm.get<{ n: bigint }>(sql`SELECT count(*) n FROM pages`)!.n,
            0n
          );
          const state = yield* sources.sourceProcessing(source.id);
          const published = yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: source.id,
              expectedRevision: state.revision,
              requestId: state.requestId!,
              document: {
                ...deletionDocument('Evidence'),
                blocks: [plainBlock('paragraph', 'Evidence', { type: 'paragraph', index: 1 })]
              }
            })
          );
          const copy = yield* documents.copySource({
            createKey: 'editable-source-copy',
            title: 'Editable copy',
            sourceId: source.id,
            revision: 1n,
            snapshotId: published.documentId
          });

          yield* documents.archive({ id: copy.id, archived: true });
          assert.ok(
            (yield* Effect.flip(sources.deleteSource({ id: source.id }))).kind === 'invalid_input'
          );
          assert.strictEqual((yield* sources.source(source.id)).id, source.id);
          assert.ok(
            (yield* sources.setSourceProject({ id: source.id, projectId: null })).projectId === null
          );
          assert.strictEqual(
            context.db.orm.get<{ n: bigint }>(sql`SELECT count(*) n FROM materials`)!.n,
            0n
          );
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'correction compares the current document and fences previous requests',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Sources.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );
    const document = {
      blocks: [plainBlock('paragraph' as const, 'before', { type: 'page' as const, page: 1 })],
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
    };

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const source = yield* sources.createSource({
            name: 'a.txt',
            bytes: new Uint8Array([1]),
            projectId: null
          });
          const state = yield* sources.sourceProcessing(source.id);
          const published = yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: source.id,
              expectedRevision: 1,
              requestId: state.requestId!,
              document
            })
          ).pipe(Effect.provideService(Database, { store: context }));
          const input = {
            id: source.id,
            documentId: published.documentId,
            ordinal: 0,
            before: 'before',
            after: 'after'
          };

          assert.ok(
            (yield* Effect.flip(sources.correctBlock({ ...input, before: 'wrong' }))).kind ===
              'invalid_input'
          );
          const next = yield* sources.correctBlock(input);

          assert.notStrictEqual(next.requestId, state.requestId);
          assert.strictEqual(next.documentId, published.documentId);
          expect((yield* sources.sourceDocument(source.id)).document).toStrictEqual(document);
          assert.ok(
            (yield* Effect.flip(
              transaction((tx) =>
                tx.store(SourceStore).publishSourceDocument({
                  id: source.id,
                  expectedRevision: 1,
                  requestId: state.requestId!,
                  document
                })
              ).pipe(Effect.provideService(Database, { store: context }))
            )).kind === 'invalid_input'
          );
          assert.strictEqual(
            context.db.orm.all(
              sql`SELECT * FROM workflow_events WHERE type = 'SourceCorrectionRequested'`
            ).length,
            1
          );
          const replacement = yield* sources.replaceSource({
            id: source.id,
            expectedRevision: 1,
            name: 'replacement.txt',
            bytes: new TextEncoder().encode('new input')
          });

          assert.ok((yield* Effect.flip(sources.correctBlock(input))).kind === 'invalid_input');
          assert.strictEqual(
            (yield* sources.sourceProcessing(source.id)).requestId,
            replacement.requestId
          );
          assert.strictEqual(
            context.db.orm.all(
              sql`SELECT * FROM workflow_events WHERE type = 'SourceCorrectionRequested'`
            ).length,
            1
          );
          yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: source.id,
              expectedRevision: 2,
              requestId: replacement.requestId!,
              document: {
                ...document,
                blocks: [correctBlockText(document.blocks[0]!, 'new input')]
              }
            })
          ).pipe(Effect.provideService(Database, { store: context }));
          assert.ok(
            (yield* sources.sourceDocument(source.id)).document.blocks[0]?.text === 'new input'
          );
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'correction request rolls back when outbox insertion fails',
  async ({ databases, expect, assert: assertions }) => {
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
            name: 'a.txt',
            bytes: new Uint8Array([1]),
            projectId: null
          });
          const state = yield* sources.sourceProcessing(source.id);
          const document = {
            blocks: [
              plainBlock('paragraph' as const, 'before', { type: 'page' as const, page: 1 })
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
          };
          const old = yield* transaction((tx) =>
            tx.store(SourceStore).publishSourceDocument({
              id: source.id,
              expectedRevision: 1,
              requestId: state.requestId!,
              document
            })
          ).pipe(Effect.provideService(Database, { store: context }));

          context.db.orm.run(
            sql`CREATE TRIGGER reject_correction BEFORE INSERT ON workflow_events WHEN NEW.type = 'SourceCorrectionRequested' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
          );
          yield* Effect.flip(
            sources.correctBlock({
              id: source.id,
              documentId: old.documentId,
              ordinal: 0,
              before: 'before',
              after: 'after'
            })
          );
          expect(yield* sources.sourceProcessing(source.id)).toStrictEqual({
            ...state,
            documentId: old.documentId
          });
          assert.strictEqual(
            context.db.orm.all(
              sql`SELECT * FROM workflow_events WHERE type = 'SourceCorrectionRequested'`
            ).length,
            0
          );
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
