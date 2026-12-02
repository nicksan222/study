/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Checks generation rejects mismatched event identity before provider access and     │
 * │ publishes each material kind with captured evidence and replayable receipts.             │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Uses provider stubs to verify identity checks precede generation and publication.      │
 * │ - Asserts durable effects against persisted state and replay behavior.                   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite drives the native workflow engine with persisted test state; it does not       │
 * │ replace production activities.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { materialGenerationInputSchema } from '@study/contracts';
import { executionIdSchema } from '@study/contracts';
import { sql } from '@study/db';
import * as s from '@study/db';
import { cancelExecution, workflowEngineLayer } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';
import type { MessageStorage, Sharding } from 'effect/cluster';
import { WorkflowEngine } from 'effect/workflow';

import { Materials } from '#server/features/materials/service/index';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { Sources } from '#server/features/sources/index';
import {
  sourceIngestionWorkflow,
  sourceIngestionHandler
} from '#server/features/sources/workflows/index';
import { chatGptPeer, eventsResponse } from '#server/platform/ai/test-support';
import { textResponseEvents, toolResponseEvents } from '#testing/responses';
import { executeAdmitted } from '#testing/workflow-admission';
import { decodedEvents, testAgents } from '#testing/workflow-engine';

import { materialGenerationWorkflow, materialGenerationHandler } from './generation.ts';

type QuizConfig = (typeof materialGenerationInputSchema.Type)['quizConfig'];

test.server.stable(
  'generates and publishes all material kinds with captured evidence and replays receipts',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(
      Layer.mergeAll(Projects.layer, Materials.layer, Sources.layer, Pages.layer)
    );
    const outboxEvents = () => decodedEvents(host.context);
    /** The latest outbox event, which must be a generation request. */
    const requested = () => {
      const event = outboxEvents().at(-1);

      assert.ok(event?.type === 'MaterialGenerationRequested', 'wrong event');

      return event;
    };

    type Requested = ReturnType<typeof requested>;

    const published = () =>
      host.context.db.orm
        .select()
        .from(s.material_generation_requests)
        .all()
        .filter((row) => row.result_version_id !== null).length;
    let calls = 0;
    let tool = true;
    let output = '';
    let duringModel: (() => Promise<unknown>) | undefined;
    let duringCall: (() => Promise<unknown>) | undefined;
    let cancel: (() => Promise<void>) | undefined;
    const bodies: string[] = [];
    /** The last generation prompt, skipping novelty reviews that follow it. */
    const lastPrompt = () =>
      bodies.findLast((body) => !body.includes('Review learning exercise novelty'));
    /** The next generation answers `content`, first calling the sources tool when `withTool`. */
    const answer = (content: unknown, withTool = false) => {
      tool = withTool;
      output = JSON.stringify(content);
    };
    const respond = async (_: Request, body: string) => {
      bodies.push(body);
      calls++;
      const action = duringCall;

      duringCall = undefined;
      await action?.();
      const auxiliary = body.includes('Plan fresh learning coverage')
        ? { focus: ['Explore fresh supported concepts'] }
        : body.includes('Review learning exercise novelty')
          ? { duplicates: [] }
          : undefined;
      const events =
        tool && !auxiliary
          ? toolResponseEvents({
              type: 'function_call',
              id: 'item1',
              call_id: 'call1',
              name: 'sources',
              arguments: '{"query":"alpha"}'
            })
          : textResponseEvents(auxiliary ? JSON.stringify(auxiliary) : output);

      if (!auxiliary) tool = false;

      return eventsResponse(events);
    };

    await chatGptPeer(respond, async (model) => {
      const services = () =>
        Layer.merge(
          workflowEngineLayer(host.context),
          testAgents({
            model: () =>
              Effect.promise(async () => {
                const action = duringModel;

                duringModel = undefined;
                await action?.();

                return model;
              }),
            searchSources: () => Effect.die('global search')
          })
        );
      let materials = await host.use(Materials);
      let sources = await host.use(Sources);
      const reopen = async () => {
        await host.reopen();
        materials = await host.use(Materials);
        sources = await host.use(Sources);
      };
      /** Runs one generation execution on a fresh engine over the current database. */
      const execute = (event: Requested, executionId: string = event.requestId) =>
        host.run(
          Effect.scoped(
            Effect.gen(function* () {
              const engine = yield* WorkflowEngine.WorkflowEngine;
              const cancellationServices = yield* Effect.context<
                WorkflowEngine.WorkflowEngine | Sharding.Sharding | MessageStorage.MessageStorage
              >();

              cancel = () =>
                Effect.runPromise(
                  cancelExecution(host.context, [materialGenerationWorkflow], {
                    id: executionIdSchema.make(executionId),
                    mode: 'unsafe'
                  }).pipe(Effect.provide(cancellationServices))
                );
              yield* engine.register(materialGenerationWorkflow, materialGenerationHandler);

              return yield* executeAdmitted(materialGenerationWorkflow, executionId, { event });
            }).pipe(Effect.provide(services()))
          )
        );
      const executeEvent = (event: Requested) => execute(event, event.eventId);
      const rejects = (event: Requested) =>
        expect(executeEvent(event)).rejects.toSatisfy(() => true);
      const project = await (await host.use(Projects)).createProject({ name: 'test' });
      const source = await sources.createSource({
        projectId: project.id,
        name: 'evidence.txt',
        bytes: new TextEncoder().encode('alpha evidence')
      });
      const state = await sources.sourceProcessing(source.id);

      assert.ok(state.requestId);
      await host.run(
        Effect.scoped(
          Effect.gen(function* () {
            const engine = yield* WorkflowEngine.WorkflowEngine;

            yield* engine.register(sourceIngestionWorkflow, sourceIngestionHandler);
            yield* executeAdmitted(sourceIngestionWorkflow, 'import-evidence', {
              event: {
                type: 'SourceProcessingRequested' as const,
                eventId: 'import-evidence',
                causationId: null,
                correlationId: state.requestId!,
                inputVersion: state.revision,
                depth: 0,
                sourceId: source.id,
                requestId: state.requestId!
              }
            });
          }).pipe(Effect.provide(services()))
        )
      );
      const exact = await sources.currentExtraction({ id: source.id });

      assert.ok(exact);
      assert.strictEqual(host.context.db.orm.select().from(s.materials).all().length, 0);
      const input = {
        kind: 'source' as const,
        sourceId: source.id,
        revision: exact.revision,
        snapshotId: exact.snapshotId
      };
      /** Requests generation from the captured source and returns its outbox event. */
      const request = async (
        title: string,
        kind: 'flashcards' | 'quiz' = 'flashcards',
        quizConfig?: QuizConfig
      ) => {
        await materials.requestMaterialGeneration({
          projectId: project.id,
          title,
          kind,
          inputs: [input],
          quizConfig
        });

        return requested();
      };

      await expect(
        execute({ ...(await request('mismatch')), kind: 'quiz' }, 'mismatch')
      ).rejects.toSatisfy(() => true);
      assert.strictEqual(calls, 0, 'a mismatched event must not reach a provider');
      const failedRequests = (requestId: string) =>
        outboxEvents().filter(
          (item) => item.type === 'MaterialGenerationFailed' && item.requestId === requestId
        );
      /** Generates `content`, then checks reopening replays the receipt without provider calls. */
      const generate = async (
        kind: 'flashcards' | 'quiz',
        content: unknown,
        quizConfig?: QuizConfig
      ) => {
        const event = await request(kind, kind, quizConfig);

        answer(content, true);
        const id = await execute(event);

        expect(lastPrompt()).toMatch(/alpha evidence/);
        const before = calls;

        await reopen();
        assert.strictEqual(await execute(event), id);
        assert.strictEqual(calls, before);
        const version = await materials.materialVersion({ id });

        assert.strictEqual(version.kind, kind);

        return version;
      };

      await generate('flashcards', {
        kind: 'flashcards',
        cards: [{ front: 'What? [1]', back: 'alpha' }]
      });
      const failing = await request('flashcards');
      const beforeCorrection = calls;

      answer({ kind: 'flashcards', cards: [{ front: 'What else? [1]', back: 'alpha' }] }, true);
      host.context.db.orm.run(
        sql`CREATE TRIGGER fail_generation BEFORE UPDATE OF creator ON material_versions WHEN NEW.creator = 'agent' BEGIN SELECT RAISE(ABORT, 'unavailable'); END`
      );
      await expect(execute(failing)).rejects.toMatchObject({ kind: 'internal' });
      expect(failedRequests(failing.requestId)).toMatchObject([{ causationId: failing.eventId }]);
      const completedCalls = calls;

      assert.strictEqual(completedCalls - beforeCorrection, 4);
      host.context.db.orm.run(sql`DROP TRIGGER fail_generation`);
      await reopen();
      await expect(execute(failing)).rejects.toMatchObject({
        kind: 'internal',
        message: 'Operation failed'
      });
      assert.strictEqual(calls, completedCalls, 'reopening must reuse the terminal failure');
      assert.strictEqual(failedRequests(failing.requestId).length, 1);
      const quiz = await generate('quiz', {
        kind: 'quiz',
        questions: [
          {
            kind: 'single_choice',
            prompt: 'Which? [1]',
            explanation: 'alpha',
            choices: [
              { text: 'yes', isCorrect: true },
              { text: 'no', isCorrect: false }
            ]
          },
          {
            kind: 'multiple_choice',
            prompt: 'Choose [1]',
            explanation: 'alpha',
            choices: [
              { text: 'a', isCorrect: true },
              { text: 'b', isCorrect: true },
              { text: 'c', isCorrect: false }
            ]
          },
          { kind: 'open', prompt: 'Explain [1]', explanation: 'alpha', referenceAnswer: 'alpha' },
          {
            kind: 'fill_blank',
            prompt: 'The captured my_value is ____.',
            explanation: 'alpha [1]',
            referenceAnswer: 'alpha'
          },
          {
            kind: 'ordering',
            prompt: 'Order the captured process.',
            explanation: 'alpha evidence [1]',
            items: [{ text: 'Initial stage' }, { text: 'Final stage' }]
          },
          {
            kind: 'matching',
            prompt: 'Match the captured terms.',
            explanation: 'alpha [1]',
            pairs: [
              { term: 'Alpha', definition: 'First' },
              { term: 'Beta', definition: 'Second' }
            ]
          },
          {
            kind: 'true_false',
            prompt: 'The captured value is alpha.',
            isTrue: true,
            explanation: 'alpha [1]'
          }
        ]
      });

      expect(quiz.content).toMatchObject({
        kind: 'quiz',
        questions: [
          { kind: 'single_choice', choices: [{ isCorrect: true }, { isCorrect: false }] },
          {
            kind: 'multiple_choice',
            choices: [{ isCorrect: true }, { isCorrect: true }, { isCorrect: false }]
          },
          { kind: 'open', referenceAnswer: 'alpha' },
          { kind: 'fill_blank', referenceAnswer: 'alpha' },
          { kind: 'ordering', items: [{ text: 'Initial stage' }, { text: 'Final stage' }] },
          {
            kind: 'matching',
            pairs: [
              { term: 'Alpha', definition: 'First' },
              { term: 'Beta', definition: 'Second' }
            ]
          },
          {
            kind: 'true_false',
            choices: [
              { text: 'true', isCorrect: true },
              { text: 'false', isCorrect: false }
            ]
          }
        ]
      });
      await generate(
        'quiz',
        {
          kind: 'quiz',
          questions: [
            {
              kind: 'open',
              prompt: 'Describe the captured evidence [1]',
              explanation: 'alpha',
              referenceAnswer: 'alpha'
            },
            {
              kind: 'ordering',
              prompt: 'Order the process.',
              explanation: 'alpha evidence [1]',
              items: [{ text: 'Initial stage' }, { text: 'Final stage' }]
            }
          ]
        },
        { questionCount: 2, choiceCount: 2, questionKind: 'mixed', difficulty: 'balanced' }
      );
      expect(lastPrompt()).toMatch(/Question kind: [^.]*\bordering\b[^.]*questions\./);

      const completedBefore = published();

      for (const [kind, content] of [
        ['flashcards', { kind: 'flashcards', cards: [{ front: 'What?', back: 'alpha' }] }],
        [
          'quiz',
          {
            kind: 'quiz',
            questions: [
              { kind: 'open', prompt: 'Explain', explanation: 'alpha', referenceAnswer: 'alpha' }
            ]
          }
        ]
      ] as const) {
        await expect(generate(kind, content)).rejects.toSatisfy(() => true);
        assert.strictEqual(published(), completedBefore, 'uncited output must not publish');
      }

      const archive = (projectId: typeof project.id | null) =>
        sources.setSourceProject({ id: source.id, projectId });
      const beforeStale = calls;

      for (const resolving of [false, true]) {
        const stale = await request('race');

        if (resolving) duringModel = () => archive(null);
        else await archive(null);

        await rejects(stale);
        assert.strictEqual(calls, beforeStale);
        await archive(project.id);
      }

      const racing = await request('race');

      answer({ kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] });
      duringCall = () => archive(null);
      await rejects(racing);
      await expect(
        materials.materialGeneration({ requestId: racing.requestId })
      ).rejects.toBeDefined();
      await archive(project.id);
      const forged = await request('race');

      answer({ kind: 'flashcards', cards: [{ front: 'Q [99]', back: 'A' }] });
      await rejects(forged);
      assert.ok(
        (await materials.materialGeneration({ requestId: forged.requestId })).resultVersionId ===
          null
      );
      const generationFailures = (generationEventId: string) =>
        outboxEvents().filter(
          (item) =>
            item.type === 'MaterialGenerationFailed' && item.generationEventId === generationEventId
        );

      expect(generationFailures(forged.eventId)).toMatchObject([
        { causationId: forged.eventId, correlationId: forged.requestId }
      ]);
      await rejects(forged);
      assert.strictEqual(generationFailures(forged.eventId).length, 1);
      await materials.retryMaterialGenerationOnce({
        requestId: forged.requestId,
        retryId: 'explicit-retry'
      });
      const retry = requested();

      await rejects({ ...retry, eventId: 'forged-retry' });
      answer({ kind: 'flashcards', cards: [{ front: 'Q [1]', back: 'A' }] }, true);
      const retryVersion = await executeEvent(retry);
      const callsAfterRetry = calls;

      assert.strictEqual(await executeEvent(retry), retryVersion);
      assert.strictEqual(calls, callsAfterRetry);
      await materials.retryMaterialGenerationOnce({
        requestId: forged.requestId,
        retryId: 'after-receipt'
      });
      assert.notOk(
        host.context.db.orm
          .select()
          .from(s.workflowEvents)
          .all()
          .some((row) => row.eventId === 'after-receipt')
      );
      const closedScope = { scopeId: 'closed-scope', projectId: project.id };

      await materials.openGenerationScope(closedScope);
      await materials.requestMaterialGenerationOnce({
        requestId: 'closed-request',
        request: {
          projectId: project.id,
          title: 'closed',
          kind: 'flashcards',
          inputs: [input],
          scopeId: 'closed-scope'
        }
      });
      await materials.closeGenerationScope(closedScope);
      const closedEvent = requested();
      const beforeClosed = calls;

      await rejects(closedEvent);
      assert.strictEqual(calls, beforeClosed);
      assert.strictEqual(generationFailures(closedEvent.eventId).length, 1);
      const cancelled = await request('race');

      answer({ kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] });
      duringCall = () => cancel!();
      await rejects(cancelled);
      expect(
        await materials.materialGeneration({ requestId: cancelled.requestId, verifyOnly: true })
      ).toMatchObject({ resultVersionId: null, cancelled: true });
      await expect(
        materials.materialGeneration({ requestId: cancelled.requestId })
      ).rejects.toMatchObject({ kind: 'cancelled' });
    });
  }
);
