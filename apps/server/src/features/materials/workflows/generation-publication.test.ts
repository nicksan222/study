import type { MaterialVersionId, StudyError } from '@study/contracts';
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
import { document } from '#testing/page-document';
import { withTestPublication } from '#testing/publication';

const services = Layer.mergeAll(Projects.layer, Materials.layer, Pages.layer);

/** An authored one-paragraph document. */
const evidence = (text: string) => document([plainBlock('paragraph', text, { type: 'authored' })]);

/** Fails the test when `effect` succeeds; otherwise yields its failure kind. */
const failureKind = <A, R>(effect: Effect.Effect<A, StudyError, R>) =>
  Effect.flip(effect).pipe(
    Effect.orDie,
    Effect.map((error) => error.kind)
  );

test.server.stable(
  'guarded generation publishes once and replays its receipt',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(services);
    const { context } = host;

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
        let published = '';

        type Publication = Parameters<typeof materials.publishMaterialGeneration>[0];

        type Questions = Extract<Publication['content'], { kind: 'quiz' }>['questions'];

        /** Asserts that publishing `input` fails as invalid input. */
        const invalid = (input: Publication) =>
          failureKind(materials.publishMaterialGeneration(input)).pipe(
            Effect.map((kind) => assert.strictEqual(kind, 'invalid_input'))
          );
        /** The error kind recorded for generation `requestId`. */
        const errorKind = (requestId: string) =>
          materials
            .materialGeneration({ requestId })
            .pipe(Effect.map((status) => status.errorKind));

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
            const inputs = [{ kind: 'page' as const, versionId: doc.version!.id }];
            const scope = { scopeId: 'publication-epoch', projectId: project.id };

            yield* materials.openGenerationScope(scope);
            const late = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              title: 'Late',
              kind: 'flashcards',
              inputs,
              scopeId: scope.scopeId
            });
            const request = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              scopeId: scope.scopeId,
              title: 'Cards',
              kind: 'flashcards',
              inputs
            });
            const citation = { marker: 1n, input: inputs[0]!, blockOrdinal: 0, quote: 'Source' };
            const value = {
              requestId: request.id,
              content: { kind: 'flashcards' as const, cards: [{ front: 'Q', back: 'A' }] },
              citations: [citation]
            };
            const other = yield* projects.createProject({ name: 'Other' });
            const foreign = yield* documents.create({
              createKey: crypto.randomUUID(),
              inputs: [],
              citations: [],
              projectId: other.id,
              title: 'Foreign',
              document: evidence('Foreign evidence')
            });

            for (const input of [
              { ...value, citations: [] },
              { ...value, content: { kind: 'quiz' as const, questions: [] } },
              { ...value, citations: [{ ...citation, quote: 'forged' }] },
              { ...value, citations: [{ ...citation, blockOrdinal: 100 }] },
              { ...value, citations: [citation, citation] },
              { ...value, citations: [{ ...citation, marker: 0n }] },
              {
                ...value,
                citations: [
                  { ...citation, input: { kind: 'page' as const, versionId: foreign.version!.id } }
                ]
              }
            ])
              yield* invalid(input);

            context.db.exec(
              "CREATE TRIGGER reject_generated_event BEFORE INSERT ON workflow_events WHEN NEW.type='MaterialPublished' BEGIN SELECT RAISE(ABORT, 'rejected'); END"
            );
            const count = context.db.orm.all(sql`SELECT * FROM materials`).length;

            yield* failureKind(materials.publishMaterialGeneration(value));
            assert.strictEqual(context.db.orm.all(sql`SELECT * FROM materials`).length, count);
            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: request.id })).resultVersionId,
              null
            );
            context.db.exec('DROP TRIGGER reject_generated_event');
            const configuredQuiz = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              title: 'Configured quiz',
              autoTitle: true,
              kind: 'quiz',
              inputs,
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
            const twoChoices = {
              ...configuredQuestion,
              choices: configuredQuestion.choices.slice(0, 2)
            };
            const question = {
              kind: 'open' as const,
              prompt: 'Q',
              explanation: 'E',
              referenceAnswer: 'A'
            };
            const configuredQuestions = [configuredQuestion, configuredQuestion];
            /** Fails configured-quiz generation `generationEventId` with a config error. */
            const failConfigured = (generationEventId: string) =>
              materials.notifyMaterialGenerationFailed({
                requestId: configuredQuiz.id,
                generationEventId,
                errorKind: 'config'
              });
            /** A configured-quiz publication of `questions`, titled unless `title` is null. */
            const configured = (
              questions: Questions,
              title: string | null = 'Source evidence and understanding'
            ) => ({
              requestId: configuredQuiz.id,
              title: title ?? undefined,
              citations: value.citations,
              content: { kind: 'quiz' as const, questions }
            });

            assert.strictEqual(yield* errorKind(configuredQuiz.id), null);
            yield* failConfigured(configuredQuiz.id);
            assert.strictEqual(yield* errorKind(configuredQuiz.id), 'config');
            yield* materials.retryMaterialGenerationOnce({
              requestId: configuredQuiz.id,
              retryId: `${configuredQuiz.id}/retry`
            });
            assert.strictEqual(yield* errorKind(configuredQuiz.id), null);
            yield* failConfigured(`${configuredQuiz.id}/retry`);
            assert.strictEqual(yield* errorKind(configuredQuiz.id), 'config');

            for (const questions of [
              [configuredQuestion],
              [configuredQuestion, twoChoices],
              [configuredQuestion, question]
            ])
              yield* invalid(configured(questions));

            yield* invalid(configured(configuredQuestions, null));
            const configuredVersion = yield* materials.publishMaterialGeneration(
              configured(configuredQuestions)
            );

            assert.strictEqual(
              (yield* materials.material({
                id: (yield* materials.materialVersion({ id: configuredVersion })).material_id
              })).title,
              'Source evidence and understanding'
            );
            assert.strictEqual(
              yield* materials.publishMaterialGeneration(configured(configuredQuestions)),
              configuredVersion
            );
            yield* invalid(configured(configuredQuestions, 'A different title'));
            expect(
              yield* materials.materialGeneration({ requestId: configuredQuiz.id })
            ).toMatchObject({ resultVersionId: configuredVersion, errorKind: null });
            const quiz = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              title: 'Quiz',
              kind: 'quiz',
              inputs,
              questionSpec: { count: 1, kind: 'open' }
            });
            /** An open-quiz publication of `questions`. */
            const openQuiz = (questions: Questions) => ({
              requestId: quiz.id,
              citations: value.citations,
              content: { kind: 'quiz' as const, questions }
            });

            yield* invalid(openQuiz([question, question]));
            yield* invalid(openQuiz([{ ...twoChoices, prompt: 'Q' }]));
            yield* materials.publishMaterialGeneration(openQuiz([question]));
            const result = yield* materials.publishMaterialGeneration(value);

            yield* materials.closeGenerationScope(scope);
            yield* invalid({ ...value, requestId: late.id });
            assert.strictEqual(yield* materials.publishMaterialGeneration(value), result);
            assert.strictEqual(
              (yield* materials.materialGeneration({ requestId: request.id })).resultVersionId,
              result
            );
            expect(yield* materials.materialVersion({ id: result })).toMatchObject({
              creator: 'agent',
              operation: 'generate',
              inputs
            });
            expect((yield* materials.citations({ id: result, limit: 10 })).items).toStrictEqual([
              {
                marker: 1n,
                input: inputs[0],
                anchor: { type: 'authored' },
                quote: 'Source',
                target: undefined
              }
            ]);
            expect(
              (yield* documents.previewDeletion({ id: doc.id })).blockedVersionIds
            ).toStrictEqual([doc.version!.id]);
            yield* invalid({
              ...value,
              content: { ...value.content, cards: [{ front: 'Changed', back: 'A' }] }
            });

            for (const content of [
              {
                kind: 'flashcards' as const,
                cards: [{ front: 'graph TD; A-->B', back: 'Answer' }]
              },
              { kind: 'quiz' as const, questions: [question] }
            ]) {
              const next = yield* materials.requestMaterialGeneration({
                projectId: project.id,
                title: 'Generated',
                kind: content.kind,
                inputs,
                instruction: 'Focus'
              });
              const id = yield* materials.publishMaterialGeneration({
                requestId: next.id,
                content,
                citations: value.citations
              });

              expect(yield* materials.materialVersion({ id })).toMatchObject({
                kind: content.kind,
                instruction: 'Focus'
              });
            }

            const stale = yield* materials.requestMaterialGeneration({
              projectId: project.id,
              title: 'Stale',
              kind: 'flashcards',
              inputs
            });

            yield* documents.archive({ id: doc.id, archived: true });
            assert.strictEqual(
              yield* failureKind(materials.materialGeneration({ requestId: stale.id })),
              'invalid_input'
            );
            yield* invalid({ ...value, requestId: stale.id });
            assert.strictEqual(yield* materials.publishMaterialGeneration(value), result);
            expect(
              context.db.orm.all(
                sql`SELECT correlation_id, depth FROM workflow_events WHERE causation_id=${request.id}`
              )
            ).toStrictEqual([{ correlation_id: request.id, depth: 1n }]);
            context.db.orm.run(sql`DELETE FROM projects WHERE id=${project.id}`);
            context.db.orm.run(sql`DELETE FROM projects WHERE id=${other.id}`);
            assert.strictEqual(
              context.db.orm.all(sql`SELECT * FROM material_generation_requests`).length,
              7
            );
            published = request.id;
          })
        );
        // A published request's result is immutable.
        assert.throws(() =>
          context.db.orm.run(
            sql`UPDATE material_generation_requests SET result_hash='changed' WHERE id=${published}`
          )
        );
      })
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
