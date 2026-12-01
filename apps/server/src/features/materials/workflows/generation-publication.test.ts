import type { MaterialVersionId } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies guarded material generation publishes once, replays its receipt without   │
 * │ duplicate writes, and retains that receipt across database reopen and a new execution.   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Reopens SQLite and retries executions to assert publication receipts remain durable.   │
 * │ - Asserts durable effects against persisted state and replay behavior.                   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite drives the native workflow engine with persisted test state; it does not       │
 * │ replace production activities.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { plainBlock } from '@study/contracts';
import { sql } from '@study/db';
import { withPublicationGuard } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { withTestPublication } from '#testing/publication';

const services = Layer.mergeAll(Projects.layer, Materials.layer, Pages.layer);

/** An authored one-paragraph document. */
const evidence = (text: string) => ({
  blocks: [plainBlock('paragraph', text, { type: 'authored' as const })],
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
});

test.server.stable(
  'guarded generation publishes once and replays its receipt',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(services);
    const { context } = host;
    let requestId: string | undefined;

    await expect(
      host.run(
        Materials.use((materials) =>
          withPublicationGuard(
            context,
            materials.publishMaterialGeneration({
              requestId: 'missing',
              content: { kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] },
              citations: []
            })
          )
        )
      )
    ).rejects.toMatchObject({ kind: 'internal' });
    await host.run(
      Effect.gen(function* () {
        const projects = yield* Projects;
        const materials = yield* Materials;
        const documents = yield* Pages;

        yield* withTestPublication(
          context,
          Effect.gen(function* () {
            const project = yield* projects.createProject({ name: 'Generation' });
            const doc = yield* documents.create({
              createKey: crypto.randomUUID(),
              inputs: [],
              citations: [],
              projectId: project.id,
              title: 'Doc',
              document: evidence('Source evidence')
            });
            const scope = { scopeId: 'publication-epoch', projectId: project.id };

            yield* materials.openGenerationScope(scope);
            const late = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              title: 'Late',
              kind: 'flashcards',
              inputs: [{ kind: 'page', versionId: doc.version!.id }],
              scopeId: scope.scopeId
            });
            const request = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              scopeId: scope.scopeId,
              title: 'Cards',
              kind: 'flashcards',
              inputs: [{ kind: 'page', versionId: doc.version!.id }]
            });
            const value = {
              requestId: request.id,
              content: { kind: 'flashcards' as const, cards: [{ front: 'Q', back: 'A' }] },
              citations: [
                {
                  marker: 1n,
                  input: { kind: 'page' as const, versionId: doc.version!.id },
                  blockOrdinal: 0,
                  quote: 'Source'
                }
              ]
            };

            assert.ok(
              (yield* Effect.flip(materials.publishMaterialGeneration({ ...value, citations: [] })))
                .kind === 'invalid_input'
            );

            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  ...value,
                  content: { kind: 'quiz', questions: [] }
                })
              )).kind === 'invalid_input'
            );
            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  ...value,
                  citations: [{ ...value.citations[0]!, quote: 'forged' }]
                })
              )).kind === 'invalid_input'
            );
            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  ...value,
                  citations: [{ ...value.citations[0]!, blockOrdinal: 100 }]
                })
              )).kind === 'invalid_input'
            );
            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  ...value,
                  citations: [value.citations[0]!, value.citations[0]!]
                })
              )).kind === 'invalid_input'
            );
            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  ...value,
                  citations: [{ ...value.citations[0]!, marker: 0n }]
                })
              )).kind === 'invalid_input'
            );
            const other = yield* projects.createProject({ name: 'Other' });
            const foreign = yield* documents.create({
              createKey: crypto.randomUUID(),
              inputs: [],
              citations: [],
              projectId: other.id,
              title: 'Foreign',
              document: {
                ...doc.version!.document,
                blocks: [plainBlock('paragraph', 'Foreign evidence', { type: 'authored' })]
              }
            });

            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  ...value,
                  citations: [
                    {
                      ...value.citations[0]!,
                      input: { kind: 'page' as const, versionId: foreign.version!.id }
                    }
                  ]
                })
              )).kind === 'invalid_input'
            );
            context.db.exec(
              "CREATE TRIGGER reject_generated_event BEFORE INSERT ON workflow_events WHEN NEW.type='MaterialPublished' BEGIN SELECT RAISE(ABORT, 'rejected'); END"
            );
            const count = context.db.orm.all(sql`SELECT * FROM materials`).length;

            yield* Effect.flip(materials.publishMaterialGeneration(value));
            assert.strictEqual(context.db.orm.all(sql`SELECT * FROM materials`).length, count);
            assert.ok(
              (yield* materials.materialGeneration({ requestId: request.id })).resultVersionId ===
                null
            );
            context.db.exec('DROP TRIGGER reject_generated_event');
            const configuredQuiz = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              title: 'Configured quiz',
              autoTitle: true,
              kind: 'quiz',
              inputs: [{ kind: 'page', versionId: doc.version!.id }],
              quizConfig: {
                questionCount: 2,
                choiceCount: 3,
                questionKind: 'choice',
                difficulty: 'balanced'
              }
            });
            const configuredQuestion = {
              kind: 'single_choice' as const,
              prompt: 'Q [1]',
              explanation: 'E',
              choices: [
                { text: 'A', isCorrect: true },
                { text: 'B', isCorrect: false },
                { text: 'C', isCorrect: false }
              ]
            };

            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: configuredQuiz.id })).errorKind,
              null
            );
            yield* materials.notifyMaterialGenerationFailed({
              requestId: configuredQuiz.id,
              generationEventId: configuredQuiz.id,
              errorKind: 'config'
            });
            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: configuredQuiz.id })).errorKind,
              'config'
            );
            const configuredRetry = `${configuredQuiz.id}/retry`;

            yield* materials.retryMaterialGenerationOnce({
              requestId: configuredQuiz.id,
              retryId: configuredRetry
            });
            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: configuredQuiz.id })).errorKind,
              null
            );
            yield* materials.notifyMaterialGenerationFailed({
              requestId: configuredQuiz.id,
              generationEventId: configuredRetry,
              errorKind: 'config'
            });
            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: configuredQuiz.id })).errorKind,
              'config'
            );
            const invalidQuestions = [
              [configuredQuestion],
              [
                configuredQuestion,
                { ...configuredQuestion, choices: configuredQuestion.choices.slice(0, 2) }
              ],
              [
                configuredQuestion,
                { kind: 'open' as const, prompt: 'Q', explanation: 'E', referenceAnswer: 'A' }
              ]
            ];

            for (const questions of invalidQuestions)
              assert.strictEqual(
                (yield* Effect.flip(
                  materials.publishMaterialGeneration({
                    requestId: configuredQuiz.id,
                    title: 'Source evidence and understanding',
                    citations: value.citations,
                    content: { kind: 'quiz', questions }
                  })
                )).kind,
                'invalid_input'
              );

            assert.strictEqual(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  requestId: configuredQuiz.id,
                  citations: value.citations,
                  content: { kind: 'quiz', questions: [configuredQuestion, configuredQuestion] }
                })
              )).kind,
              'invalid_input'
            );
            const configuredVersion = yield* materials.publishMaterialGeneration({
              requestId: configuredQuiz.id,
              title: 'Source evidence and understanding',
              citations: value.citations,
              content: { kind: 'quiz', questions: [configuredQuestion, configuredQuestion] }
            });

            assert.strictEqual(
              (yield* materials.material({
                id: (yield* materials.materialVersion({ id: configuredVersion })).material_id
              })).title,
              'Source evidence and understanding'
            );
            assert.strictEqual(
              yield* materials.publishMaterialGeneration({
                requestId: configuredQuiz.id,
                title: 'Source evidence and understanding',
                citations: value.citations,
                content: { kind: 'quiz', questions: [configuredQuestion, configuredQuestion] }
              }),
              configuredVersion
            );
            assert.strictEqual(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  requestId: configuredQuiz.id,
                  title: 'A different title',
                  citations: value.citations,
                  content: { kind: 'quiz', questions: [configuredQuestion, configuredQuestion] }
                })
              )).kind,
              'invalid_input'
            );

            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: configuredQuiz.id }))
                .resultVersionId,
              configuredVersion
            );
            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: configuredQuiz.id })).errorKind,
              null
            );
            const quiz = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              title: 'Quiz',
              kind: 'quiz',
              inputs: [{ kind: 'page', versionId: doc.version!.id }],
              questionSpec: { count: 1, kind: 'open' }
            });
            const question = {
              kind: 'open' as const,
              prompt: 'Q',
              explanation: 'E',
              referenceAnswer: 'A'
            };

            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  requestId: quiz.id,
                  citations: value.citations,
                  content: { kind: 'quiz', questions: [question, question] }
                })
              )).kind === 'invalid_input'
            );
            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  requestId: quiz.id,
                  citations: value.citations,
                  content: {
                    kind: 'quiz',
                    questions: [
                      {
                        kind: 'single_choice',
                        prompt: 'Q',
                        explanation: 'E',
                        choices: [
                          { text: 'A', isCorrect: true },
                          { text: 'B', isCorrect: false }
                        ]
                      }
                    ]
                  }
                })
              )).kind === 'invalid_input'
            );
            yield* materials.publishMaterialGeneration({
              requestId: quiz.id,
              citations: value.citations,
              content: { kind: 'quiz', questions: [question] }
            });
            const result = yield* materials.publishMaterialGeneration(value);

            yield* materials.closeGenerationScope(scope);
            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({ ...value, requestId: late.id })
              )).kind === 'invalid_input'
            );
            assert.strictEqual(yield* materials.publishMaterialGeneration(value), result);
            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: request.id })).resultVersionId,
              result
            );

            assert.ok((yield* materials.materialVersion({ id: result })).creator === 'agent');
            const published = yield* materials.materialVersion({ id: result });

            assert.ok(published.operation === 'generate');
            expect(published.inputs).toStrictEqual([{ kind: 'page', versionId: doc.version!.id }]);
            expect((yield* materials.citations({ id: result, limit: 10 })).items).toStrictEqual([
              {
                marker: 1n,
                input: { kind: 'page', versionId: doc.version!.id },
                anchor: { type: 'authored' },
                quote: 'Source',
                target: undefined
              }
            ]);
            const blocked = yield* documents.previewDeletion({ id: doc.id });

            expect(blocked.blockedVersionIds).toStrictEqual([doc.version!.id]);
            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({
                  ...value,
                  content: { ...value.content, cards: [{ front: 'Changed', back: 'A' }] }
                })
              )).kind === 'invalid_input'
            );

            for (const content of [
              {
                kind: 'flashcards' as const,
                cards: [{ front: 'graph TD; A-->B', back: 'Answer' }]
              },
              {
                kind: 'quiz' as const,
                questions: [
                  { kind: 'open' as const, prompt: 'Q', explanation: 'E', referenceAnswer: 'A' }
                ]
              }
            ]) {
              const next = yield* materials.requestMaterialGeneration({
                projectId: project.id,
                title: 'Generated',
                kind: content.kind,
                inputs: [{ kind: 'page', versionId: doc.version!.id }],
                instruction: 'Focus'
              });
              const id = yield* materials.publishMaterialGeneration({
                requestId: next.id,
                content,
                citations: value.citations
              });
              const version = yield* materials.materialVersion({ id });

              assert.strictEqual(version.kind, content.kind);
              assert.ok(version.instruction === 'Focus');
            }

            const stale = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              title: 'Stale',
              kind: 'flashcards',
              inputs: [{ kind: 'page', versionId: doc.version!.id }]
            });

            yield* documents.archive({ id: doc.id, archived: true });
            assert.ok(
              (yield* Effect.flip(materials.materialGeneration({ requestId: stale.id }))).kind ===
                'invalid_input'
            );
            assert.ok(
              (yield* Effect.flip(
                materials.publishMaterialGeneration({ ...value, requestId: stale.id })
              )).kind === 'invalid_input'
            );
            assert.strictEqual(yield* materials.publishMaterialGeneration(value), result);
            const events = context.db.orm.all<{
              type: string;
              causation_id: string;
              correlation_id: string;
              depth: number;
            }>(
              sql`SELECT type, causation_id, correlation_id, depth FROM workflow_events WHERE causation_id=${request.id}`
            );

            assert.strictEqual(events.length, 1);
            assert.strictEqual(events[0]!.correlation_id, request.id);
            expect(events[0]!.depth).toBe(1n);
            context.db.orm.run(sql`DELETE FROM projects WHERE id=${project.id}`);
            context.db.orm.run(sql`DELETE FROM projects WHERE id=${other.id}`);
            assert.strictEqual(
              context.db.orm.all(sql`SELECT * FROM material_generation_requests`).length,
              7
            );
            requestId = request.id;
          })
        );
      })
    );
    assert.isDefined(requestId);
    // A published request's result is immutable.
    assert.throws(() =>
      context.db.orm.run(
        sql`UPDATE material_generation_requests SET result_hash='changed' WHERE id=${requestId}`
      )
    );
  }
);

test.server.stable(
  'receipt persists across reopen and a new workflow execution',
  async ({ feature, expect }) => {
    const host = await feature(services);
    const project = await (await host.use(Projects)).createProject({ name: 'Reopen' });
    const doc = await (
      await host.use(Pages)
    ).create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      projectId: project.id,
      title: 'Doc',
      document: evidence('Evidence')
    });
    const input = { kind: 'page' as const, versionId: doc.version!.id };
    const { id: requestId } = await (
      await host.use(Materials)
    ).requestMaterialGeneration({
      projectId: project.id,
      title: 'Cards',
      kind: 'flashcards',
      inputs: [input]
    });
    /** Publishes the same generation in a new workflow execution on the current database. */
    const publish = async () => {
      let id: MaterialVersionId | undefined;

      await host.run(
        Materials.use((materials) =>
          withTestPublication(
            host.context,
            materials
              .publishMaterialGeneration({
                requestId,
                content: { kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] },
                citations: [{ marker: 1n, input, blockOrdinal: 0, quote: 'Evidence' }]
              })
              .pipe(Effect.map((published) => void (id = published)))
          )
        )
      );

      return id;
    };
    const resultId = await publish();

    expect(resultId).toBeDefined();
    await host.reopen();
    expect(
      (await (await host.use(Materials)).materialGeneration({ requestId })).resultVersionId
    ).toBe(resultId);
    expect(await publish()).toBe(resultId);

    const { orm } = host.context.db;

    expect(
      orm.all(sql`SELECT * FROM workflow_events WHERE causation_id=${requestId}`)
    ).toHaveLength(1);
    expect(orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);
