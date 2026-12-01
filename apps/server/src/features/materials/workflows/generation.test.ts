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
import { defaultAgentRules } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import { executionIdSchema } from '@study/contracts';
import { sql } from '@study/db';
import * as s from '@study/db';
import {
  agentsLayer,
  normalizeError,
  WorkflowConfiguration,
  cancelExecution,
  workflowEngineLayer,
  decodeEvent
} from '@study/server';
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
import { textResponseEvents, toolResponseEvents } from '#testing/responses';
import { withTestAdmission } from '#testing/workflow-admission';

import { materialGenerationWorkflow, materialGenerationHandler } from './generation.ts';

/** Generation domain services over a test database, with outbox inspection. */
async function open(
  feature: test.server.Context['feature'],
  assertions: test.server.Context['assert']
) {
  const assert: test.Assert = assertions;
  const host = await feature(
    Layer.mergeAll(Projects.layer, Materials.layer, Sources.layer, Pages.layer)
  );
  /** Every persisted outbox event, decoded. */
  const outboxEvents = () =>
    host.context.db.orm
      .select()
      .from(s.workflowEvents)
      .all()
      .map((row) => decodeEvent(row.payload));

  return {
    host,
    outboxEvents,
    /** The latest outbox event, which must be a generation request. */
    requested() {
      const event = outboxEvents().at(-1);

      assert.ok(event?.type === 'MaterialGenerationRequested', 'wrong event');

      return event;
    },
    published: () =>
      host.context.db.orm
        .select()
        .from(s.material_generation_requests)
        .all()
        .filter((row) => row.result_version_id !== null).length,
    /** The workflow engine and generation agents over the current database. */
    withEngine: (
      model: Parameters<typeof agentsLayer>[0]['model'],
      searchSources: Parameters<typeof agentsLayer>[0]['searchSources']
    ) =>
      Layer.mergeAll(
        workflowEngineLayer(host.context),
        Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('test') }),
        agentsLayer({
          model,
          language: 'en',
          rules: Effect.succeed(defaultAgentRules),
          searchSources
        })
      )
  };
}

type Requested = ReturnType<Awaited<ReturnType<typeof open>>['requested']>;

const evidenceDocument = {
  blocks: [plainBlock('paragraph', 'alpha', { type: 'authored' as const })],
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

test.server.stable(
  'rejects mismatched generation event before reaching a provider',
  async ({ feature, createAiMock, expect, assert }) => {
    using mock = createAiMock();
    const { host, requested, withEngine } = await open(feature, assert);
    const project = await (await host.use(Projects)).createProject({ name: 'test' });
    const doc = await (
      await host.use(Pages)
    ).create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      projectId: project.id,
      title: 'doc',
      document: evidenceDocument
    });

    await (
      await host.use(Materials)
    ).requestMaterialGeneration({
      projectId: project.id,
      title: 'cards',
      kind: 'flashcards',
      inputs: [{ kind: 'page', versionId: doc.version!.id }]
    });
    const event = { ...requested(), kind: 'quiz' as const };

    await expect(
      host.run(
        Effect.scoped(
          Effect.gen(function* () {
            const engine = yield* WorkflowEngine.WorkflowEngine;

            yield* engine.register(materialGenerationWorkflow, materialGenerationHandler);

            return yield* withTestAdmission(
              host.context,
              materialGenerationWorkflow,
              'mismatch',
              { event },
              engine.execute(materialGenerationWorkflow, {
                executionId: 'mismatch',
                payload: { event }
              })
            );
          }).pipe(
            Effect.provide(
              withEngine(
                (tier, call) =>
                  mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError)),
                () => Effect.succeed([])
              )
            )
          )
        )
      )
    ).rejects.toSatisfy(() => true);
  }
);

test.server.stable(
  'generates and publishes all material kinds with captured evidence and replays receipts',
  async ({ feature, onTestFinished, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const { createChatGptModel } = await import('@study/server');
    const { AuthManager } = await import('@study/server');
    const { host, requested, outboxEvents, published, withEngine } = await open(
      feature,
      assertions
    );
    let calls = 0;
    let tool = true;
    let output = '';
    let duringModel: (() => Promise<void>) | undefined;
    let duringCall: (() => Promise<void>) | undefined;
    let cancel: (() => Promise<void>) | undefined;
    const bodies: string[] = [];
    const peer = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (req) => {
        const body = await req.text();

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
        const call = {
          type: 'function_call',
          id: 'item1',
          call_id: 'call1',
          name: 'sources',
          arguments: '{"query":"alpha"}'
        };
        const events =
          tool && !auxiliary
            ? toolResponseEvents(call)
            : textResponseEvents(auxiliary ? JSON.stringify(auxiliary) : output);

        if (!auxiliary) tool = false;

        return new Response(
          events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n',
          { headers: { 'content-type': 'text/event-stream' } }
        );
      }
    });

    onTestFinished(() => peer.stop(true));
    assert.ok(peer.port, 'missing address');
    const base = peer.url.origin;
    const auth = new AuthManager({ issuer: base, saveRefresh: async () => {} });

    onTestFinished(() => auth.dispose());

    await auth.replace(
      { subject: 'u', clientId: 'c', sharing: true, refreshToken: 'r' },
      { accessToken: 'token', expiresIn: 3600 }
    );
    const model = createChatGptModel({ auth, modelId: 'test', baseUrl: base });
    const services = () =>
      withEngine(
        () =>
          Effect.promise(async () => {
            const action = duringModel;

            duringModel = undefined;
            await action?.();

            return model;
          }),
        () => Effect.die('global search')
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

            return yield* withTestAdmission(
              host.context,
              materialGenerationWorkflow,
              executionId,
              { event },
              engine.execute(materialGenerationWorkflow, { executionId, payload: { event } })
            );
          }).pipe(Effect.provide(services()))
        )
      );
    const project = await (await host.use(Projects)).createProject({ name: 'test' });
    const source = await sources.createSource({
      projectId: project.id,
      name: 'evidence.txt',
      bytes: new TextEncoder().encode('alpha evidence')
    });
    const state = await sources.sourceProcessing(source.id);

    assert.ok(state.requestId);
    const ingestion = {
      event: {
        type: 'SourceProcessingRequested' as const,
        eventId: 'import-evidence',
        causationId: null,
        correlationId: state.requestId,
        inputVersion: state.revision,
        depth: 0,
        sourceId: source.id,
        requestId: state.requestId
      }
    };

    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.register(sourceIngestionWorkflow, sourceIngestionHandler);
          yield* withTestAdmission(
            host.context,
            sourceIngestionWorkflow,
            'import-evidence',
            ingestion,
            engine.execute(sourceIngestionWorkflow, {
              executionId: 'import-evidence',
              payload: ingestion
            })
          );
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
      quizConfig?: (typeof materialGenerationInputSchema.Type)['quizConfig']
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
    const failedRequests = (requestId: string) =>
      outboxEvents().filter(
        (item) => item.type === 'MaterialGenerationFailed' && item.requestId === requestId
      );
    const generate = async (
      kind: 'flashcards' | 'quiz',
      content: unknown,
      failure?: 'publication',
      quizConfig?: (typeof materialGenerationInputSchema.Type)['quizConfig']
    ) => {
      const event = await request(kind, kind, quizConfig);

      tool = true;
      output = JSON.stringify(content);

      if (failure) {
        const beforeCorrection = calls;

        host.context.db.orm.run(
          sql`CREATE TRIGGER fail_generation BEFORE UPDATE OF creator ON material_versions WHEN NEW.creator = 'agent' BEGIN SELECT RAISE(ABORT, 'unavailable'); END`
        );

        let rejected: unknown;

        await expect(execute(event)).rejects.toSatisfy((error) => {
          rejected = error;

          return true;
        });
        const diagnostic = JSON.stringify(rejected, (_key, value) =>
          value instanceof Error ? { message: value.message, cause: value.cause } : value
        );
        const failures = failedRequests(event.requestId);

        assert.strictEqual(failures.length, 1, diagnostic);
        assert.strictEqual(failures[0]?.causationId, event.eventId);
        const completedCalls = calls;

        assert.strictEqual(completedCalls - beforeCorrection, 4, diagnostic);
        host.context.db.orm.run(sql`DROP TRIGGER fail_generation`);
        await reopen();
        expect(rejected).toMatchObject({ kind: 'internal' });
        await expect(execute(event)).rejects.toMatchObject({
          kind: 'internal',
          message: 'Operation failed'
        });
        assert.strictEqual(calls, completedCalls, 'reopening must reuse the terminal failure');
        assert.strictEqual(failedRequests(event.requestId).length, 1);

        return undefined;
      }

      const id = await execute(event);

      expect(
        bodies.findLast((body) => !body.includes('Review learning exercise novelty'))!
      ).toMatch(/alpha evidence/);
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
    await generate(
      'flashcards',
      { kind: 'flashcards', cards: [{ front: 'What else? [1]', back: 'alpha' }] },
      'publication'
    );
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

    assert.ok(quiz?.content.kind === 'quiz');
    const [single, multiple, openQuestion, blank, ordering, matching, boolean] =
      quiz.content.questions;

    assert.ok(single?.kind === 'single_choice');
    expect(single.choices.map((choice) => choice.isCorrect)).toStrictEqual([true, false]);
    assert.ok(multiple?.kind === 'multiple_choice');
    expect(multiple.choices.map((choice) => choice.isCorrect)).toStrictEqual([true, true, false]);
    assert.ok(openQuestion?.kind === 'open');
    assert.ok(openQuestion.referenceAnswer === 'alpha');
    assert.ok(blank?.kind === 'fill_blank');
    assert.equal(blank.referenceAnswer, 'alpha');
    assert.ok(ordering?.kind === 'ordering');
    assert.deepEqual(
      ordering.items.map((item) => item.text),
      ['Initial stage', 'Final stage']
    );
    assert.ok(matching?.kind === 'matching');
    assert.deepEqual(
      matching.pairs.map((p) => [p.term, p.definition]),
      [
        ['Alpha', 'First'],
        ['Beta', 'Second']
      ]
    );
    assert.ok(boolean?.kind === 'true_false');
    assert.deepEqual(
      boolean.choices.map((choice) => [choice.text, choice.isCorrect]),
      [
        ['true', true],
        ['false', false]
      ]
    );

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
      undefined,
      { questionCount: 2, choiceCount: 2, questionKind: 'mixed', difficulty: 'balanced' }
    );
    expect(bodies.findLast((body) => !body.includes('Review learning exercise novelty'))).toMatch(
      /Question kind: [^.]*\bordering\b[^.]*questions\./
    );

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

    const executeEvent = (event: Requested) => execute(event, event.eventId);
    const archive = (projectId: typeof project.id | null) =>
      sources.setSourceProject({ id: source.id, projectId });
    const stale = await request('race');

    await archive(null);
    const beforeStale = calls;

    await expect(executeEvent(stale)).rejects.toSatisfy(() => true);
    assert.strictEqual(calls, beforeStale);
    await archive(project.id);
    const resolver = await request('race');

    duringModel = async () => {
      await archive(null);
    };
    await expect(executeEvent(resolver)).rejects.toSatisfy(() => true);
    assert.strictEqual(calls, beforeStale);
    await archive(project.id);
    const racing = await request('race');

    tool = false;
    output = JSON.stringify({ kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] });
    duringCall = async () => {
      await archive(null);
    };
    await expect(executeEvent(racing)).rejects.toSatisfy(() => true);
    await expect(
      materials.materialGeneration({ requestId: racing.requestId })
    ).rejects.toBeDefined();
    await archive(project.id);
    const forged = await request('race');

    tool = false;
    output = JSON.stringify({ kind: 'flashcards', cards: [{ front: 'Q [99]', back: 'A' }] });
    await expect(executeEvent(forged)).rejects.toSatisfy(() => true);
    assert.ok(
      (await materials.materialGeneration({ requestId: forged.requestId })).resultVersionId === null
    );
    const generationFailures = (generationEventId: string) =>
      outboxEvents().filter(
        (item) =>
          item.type === 'MaterialGenerationFailed' && item.generationEventId === generationEventId
      );

    expect(generationFailures(forged.eventId)).toMatchObject([
      { causationId: forged.eventId, correlationId: forged.requestId }
    ]);
    await expect(executeEvent(forged)).rejects.toSatisfy(() => true);
    assert.strictEqual(generationFailures(forged.eventId).length, 1);
    await materials.retryMaterialGenerationOnce({
      requestId: forged.requestId,
      retryId: 'explicit-retry'
    });
    const retry = requested();

    await expect(executeEvent({ ...retry, eventId: 'forged-retry' })).rejects.toSatisfy(() => true);
    tool = true;
    output = JSON.stringify({ kind: 'flashcards', cards: [{ front: 'Q [1]', back: 'A' }] });
    const retryVersion = await executeEvent(retry);
    const callsAfterRetry = calls;

    assert.strictEqual(await executeEvent(retry), retryVersion);
    assert.strictEqual(calls, callsAfterRetry);
    await materials.retryMaterialGenerationOnce({
      requestId: forged.requestId,
      retryId: 'after-receipt'
    });
    assert.ok(
      host.context.db.orm
        .select()
        .from(s.workflowEvents)
        .all()
        .some((row) => row.eventId === 'after-receipt') === false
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

    await expect(executeEvent(closedEvent)).rejects.toSatisfy(() => true);
    assert.strictEqual(calls, beforeClosed);
    assert.strictEqual(generationFailures(closedEvent.eventId).length, 1);
    const cancelled = await request('race');

    tool = false;
    output = JSON.stringify({ kind: 'flashcards', cards: [{ front: 'Q', back: 'A' }] });
    duringCall = async () => {
      await cancel!();
    };
    await expect(executeEvent(cancelled)).rejects.toSatisfy(() => true);
    expect(
      await materials.materialGeneration({ requestId: cancelled.requestId, verifyOnly: true })
    ).toMatchObject({ resultVersionId: null, cancelled: true });
    await expect(
      materials.materialGeneration({ requestId: cancelled.requestId })
    ).rejects.toMatchObject({ kind: 'cancelled' });
  }
);
