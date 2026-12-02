import { failureSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Checks grading checkpoints provider output and rejects stale or manual             │
 * │ submissions; practice slots reuse their generation request and ignore manual             │
 * │ publication.                                                                             │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Uses provider stubs and persisted workflow state to check grading fences and replay.   │
 * │ - Asserts durable effects against persisted state and replay behavior.                   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite drives the native workflow engine with persisted test state; it does not       │
 * │ replace production activities.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { defaultAgentRules } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import { executionIdSchema } from '@study/contracts';
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import {
  agentsLayer,
  normalizeError,
  reconcileCancellation,
  WorkflowConfiguration,
  cancelExecution,
  withPublicationGuard
} from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { Activity, DurableDeferred, Workflow, WorkflowEngine } from 'effect/workflow';

import { learningGradeAgent } from '#server/features/learning/agents/learning-grade';
import { Learning } from '#server/features/learning/service/index';
import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';
import { executeAdmitted } from '#testing/workflow-admission';
import { awaitReply, decodedEvents, testWorkflowEngine } from '#testing/workflow-engine';

import {
  quizGradingHandler,
  quizGradingWorkflow,
  practiceSlotWorkflow,
  practiceSlotHandler,
  practiceFailureWorkflow,
  practiceFailureHandler,
  practicePublicationWorkflow,
  practicePublicationHandler
} from './index.ts';

const learningLayer = Learning.layer.pipe(
  Layer.provideMerge(Settings.layer),
  Layer.provideMerge(Materials.layer),
  Layer.provideMerge(Pages.layer)
);

test.server.stable(
  'grading checkpoints provider output and fences stale and manual submissions',
  async ({ feature, createAiMock, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    using mock = createAiMock();
    const grade = (answer: string, hold = false) =>
      mock.next(learningGradeAgent, {
        input: { prompt: JSON.stringify({ question: 'Question', reference: 'Reference', answer }) },
        output: { verdict: 'partly', feedback: 'Good' },
        hold
      });
    const host = await feature(
      quizGradingWorkflow.toLayer(quizGradingHandler).pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            learningLayer,
            Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('test') }),
            agentsLayer({
              model: (tier, call) =>
                mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError)),
              language: 'en',
              rules: Effect.succeed(defaultAgentRules),
              searchSources: () => Effect.succeed([])
            })
          )
        ),
        Layer.provideMerge(testWorkflowEngine)
      )
    );
    const response = () => host.context.db.orm.select().from(s.material_quiz_responses).get();
    let learning = await host.use(Learning);
    const db = host.context.db.orm;
    const project = db
      .insert(s.projects)
      .values({ name: 'P', created_at: 1n, updated_at: 1n })
      .returning()
      .get();
    const material = db
      .insert(s.materials)
      .values({ kind: 'quiz', title: 'Q', created_at: 1n, updated_at: 1n })
      .returning()
      .get();

    db.insert(s.project_materials)
      .values({ project_id: project.id, material_id: material.id })
      .run();
    const version = db
      .insert(s.material_versions)
      .values({ material_id: material.id, kind: 'quiz', number: 1n, created_at: 1n })
      .returning()
      .get();

    db.insert(s.material_quiz_versions).values({ version_id: version.id }).run();
    const question = db
      .insert(s.material_quiz_questions)
      .values({
        version_id: version.id,
        position: 0n,
        kind: 'open',
        prompt: 'Question',
        explanation: 'Explanation'
      })
      .returning()
      .get();

    db.insert(s.material_quiz_open_answers)
      .values({ question_id: question.id, reference_answer: 'Reference' })
      .run();
    db.update(s.material_versions)
      .set({ status: 'published', published_at: 1n })
      .where(eq(s.material_versions.id, version.id))
      .run();
    const attempt = await learning.startQuiz({ versionId: version.id });
    const ids = { attemptId: attempt.id, questionId: question.id };
    const submit = async (answer: string) => {
      await learning.answerQuestion({ ...ids, answer: { type: 'open', answer } });
      const event = decodedEvents(host.context).at(-1);

      assert.ok(event?.type === 'QuizAnswerSubmitted', 'wrong event');

      return event;
    };
    const execute = (event: Awaited<ReturnType<typeof submit>>, id: string) =>
      host.run(executeAdmitted(quizGradingWorkflow, id, { event }));
    const old = await submit('same');
    const current = await submit('same');

    await expect(execute(old, 'stale')).rejects.toBeDefined();
    mock.verify();
    db.run(
      sql`CREATE TRIGGER fail_grade BEFORE UPDATE OF score ON material_quiz_responses BEGIN SELECT RAISE(ABORT, 'publication unavailable'); END`
    );
    grade('same');
    await expect(execute(current, 'failed-publication')).rejects.toBeDefined();
    mock.verify();
    db.run(sql`DROP TRIGGER fail_grade`);
    grade('same');
    await execute(current, 'replay');
    mock.verify();
    await host.reopen();
    learning = await host.use(Learning);
    await execute(current, 'replay');
    mock.verify();
    expect(response()?.score).toBe(0.5);
    const racing = await submit('racing');
    const racingGrade = grade('racing', true);

    await Promise.all([
      expect(execute(racing, 'race')).rejects.toBeDefined(),
      (async () => {
        await racingGrade.called;
        await submit('newer');
        racingGrade.release();
      })()
    ]);
    expect(response()?.score).toBeNull();
    const manualRace = await submit('manual race');
    const manualGrade = grade('manual race', true);
    const manualExecution = execute(manualRace, 'manual-race');

    await manualGrade.called;
    await learning.gradeResponse({ ...ids, score: 1, feedback: 'Manual race' });
    manualGrade.release();
    await manualExecution;
    expect(response()).toMatchObject({ score: 1, feedback: 'Manual race' });
    const manual = await submit('manual');

    await learning.gradeResponse({ ...ids, score: 1, feedback: 'Manual' });
    await expect(execute(manual, 'manual')).rejects.toBeDefined();
    mock.verify();
    expect(response()?.score).toBe(1);
    const finished = await submit('finished');

    await learning.finishQuiz({ attemptId: attempt.id });
    grade('finished');
    expect(await execute(finished, 'finished')).toMatchObject({
      status: 'completed',
      scoring: { score: 0.5 }
    });
    mock.verify();

    for (const change of [{ score: 1 }, { answer: 'changed' }]) {
      expect(() =>
        host.context.db.orm
          .update(s.material_quiz_responses)
          .set(change)
          .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
          .run()
      ).toThrow();
    }

    const beforeGrade = response()!;

    await execute(finished, 'finished');
    expect(response()).toStrictEqual(beforeGrade);
    await expect(
      learning.answerQuestion({
        ...ids,
        answer: { type: 'open', answer: 'edited after completion' }
      })
    ).rejects.toBeDefined();
    await expect(
      learning.gradeResponse({ ...ids, score: 1, feedback: 'manual edit' })
    ).rejects.toBeDefined();
  }
);

test.server.stable(
  'practice slot workflow reuses its generation request and ignores manual publication',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(learningLayer.pipe(Layer.provideMerge(testWorkflowEngine)));
    const { context } = host;
    const db = context.db.orm;
    const project = db
      .insert(s.projects)
      .values({ name: 'Practice', created_at: 1n, updated_at: 1n })
      .returning()
      .get();

    // Ad hoc workflows close over values created here and share the engine scope with a
    // discarded execution that is cancelled later, so this scenario stays in one Effect.
    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const materials = yield* Materials;
          const learning = yield* Learning;
          const engine = yield* WorkflowEngine.WorkflowEngine;
          const doc = yield* (yield* Pages).create({
            createKey: crypto.randomUUID(),
            inputs: [],
            citations: [],
            projectId: project.id,
            title: 'Document',
            document: {
              blocks: [plainBlock('paragraph', 'Practice source', { type: 'authored' })],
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
          });

          yield* learning.startPractice({
            projectId: project.id,
            inputs: [{ kind: 'page', versionId: doc.version!.id }]
          });
          const [event] = decodedEvents(context, 'PracticeSlotRequested');

          assert.ok(event, 'wrong event');

          assert.ok(yield* learning.practiceSlot(event.slotId));
          yield* engine.register(practiceSlotWorkflow, practiceSlotHandler);
          yield* engine.register(practicePublicationWorkflow, practicePublicationHandler);
          yield* executeAdmitted(practiceSlotWorkflow, 'practice-a', { event });
          const settings = yield* Settings;
          const appSettings = yield* settings.appSettings();

          yield* settings.saveAppSettings({ ...appSettings, language: 2 });
          yield* executeAdmitted(practiceSlotWorkflow, 'practice-b', { event });
          assert.strictEqual(db.select().from(s.material_generation_requests).all().length, 1);
          assert.strictEqual(
            db
              .select()
              .from(s.workflowEvents)
              .all()
              .filter((row) => row.type === 'MaterialGenerationRequested').length,
            1
          );
          const terminal = Workflow.make('practice-terminal-test', {
            payload: { id: Schema.String },
            success: Schema.Boolean,
            error: failureSchema,
            idempotencyKey: ({ id }) => id
          });

          yield* engine.register(terminal, () =>
            Effect.fail({ kind: 'config' as const, message: 'private', retryAfterMs: null })
          );
          yield* Effect.flip(executeAdmitted(terminal, 'failed-generation', { id: event.slotId }));
          db.insert(s.workflowReceipts)
            .values({
              eventId: event.slotId,
              subscription: 'material-generation',
              workflowVersion: 1,
              inputVersion: 1,
              executionId: 'failed-generation',
              createdAt: Date.now()
            })
            .run();
          const derived = (yield* learning.practice({ projectId: project.id })).slots[0]!;

          assert.ok(derived.status === 'failed');
          assert.ok(derived.failureKind === 'config');
          yield* engine.register(practiceFailureWorkflow, practiceFailureHandler);
          const failedEvent = {
            type: 'MaterialGenerationFailed' as const,
            eventId: 'practice-failure',
            correlationId: event.slotId,
            causationId: event.slotId,
            inputVersion: 1,
            depth: 0,
            requestId: event.slotId,
            projectId: project.id,
            kind: 'quiz' as const,
            generationEventId: event.slotId,
            errorKind: 'config' as const
          };

          assert.strictEqual(
            yield* executeAdmitted(practiceFailureWorkflow, 'record-failure', {
              event: failedEvent
            }),
            true
          );
          const failed = (yield* learning.practice({ projectId: project.id })).slots[0]!;

          assert.ok(failed.status === 'failed');
          assert.ok(failed.failureKind === 'config');
          const retried = yield* learning.retryPracticeQuestion({ slotId: event.slotId });

          assert.strictEqual(retried.slotId, failed.slotId);
          assert.strictEqual(retried.ordinal, failed.ordinal);
          assert.strictEqual(retried.kind, failed.kind);
          expect(retried.inputs).toStrictEqual(failed.inputs);
          yield* learning.retryPracticeQuestion({ slotId: event.slotId });
          assert.strictEqual(
            yield* executeAdmitted(practiceFailureWorkflow, 'stale-failure', {
              event: failedEvent
            }),
            false
          );
          const retryEvent = decodedEvents(context, 'PracticeSlotRequested').find(
            (value) => value.slotId === event.slotId && value.eventId !== event.eventId
          );

          assert.ok(retryEvent, 'missing retry event');

          yield* executeAdmitted(practiceSlotWorkflow, 'practice-retry', { event: retryEvent });
          assert.strictEqual(
            db
              .select()
              .from(s.workflowEvents)
              .all()
              .filter((row) => row.type === 'MaterialGenerationRequested').length,
            2
          );
          const secondEvent = decodedEvents(context, 'PracticeSlotRequested').find(
            (value) => value.slotId !== event.slotId
          );

          assert.ok(secondEvent, 'missing second slot');

          yield* executeAdmitted(practiceSlotWorkflow, 'practice-second', { event: secondEvent });
          const cancelledWorkflow = Workflow.make('practice-cancel-test', {
            payload: { id: Schema.String },
            idempotencyKey: ({ id }) => id
          });
          const gate = DurableDeferred.make('practice-cancel-gate');

          yield* engine.register(cancelledWorkflow, () => DurableDeferred.await(gate));
          yield* executeAdmitted(
            cancelledWorkflow,
            'cancelled-generation',
            { id: secondEvent.slotId },
            { discard: true }
          );

          yield* awaitReply(cancelledWorkflow, 'cancelled-generation', 'Suspended');

          yield* cancelExecution(context, [cancelledWorkflow], {
            id: executionIdSchema.make('cancelled-generation'),
            mode: 'safe'
          });
          yield* reconcileCancellation(
            context,
            cancelledWorkflow,
            'cancelled-generation',
            'safe',
            true
          );
          db.insert(s.workflowReceipts)
            .values({
              eventId: secondEvent.slotId,
              subscription: 'material-generation',
              workflowVersion: 1,
              inputVersion: 1,
              executionId: 'cancelled-generation',
              createdAt: Date.now()
            })
            .run();
          const cancelledSlot = (yield* learning.practice({ projectId: project.id })).slots.find(
            (slot) => slot.slotId === secondEvent.slotId
          )!;

          expect(
            db
              .select()
              .from(s.workflow_executions)
              .where(eq(s.workflow_executions.execution_id, 'cancelled-generation'))
              .get()?.status
          ).toBe('cancelled');
          expect(cancelledSlot.status).toBe('failed');
          assert.ok(cancelledSlot.failureKind === 'cancelled');
          assert.ok(
            (yield* learning.retryPracticeQuestion({ slotId: secondEvent.slotId })).status ===
              'pending'
          );
          const publisher = Workflow.make('practice-test-publisher', {
            payload: { id: Schema.String },
            success: Schema.BigInt,
            error: failureSchema,
            idempotencyKey: ({ id }) => id
          });

          yield* engine.register(publisher, ({ id }) =>
            Activity.make({
              name: 'publish',
              success: Schema.BigInt,
              error: failureSchema,
              execute: withPublicationGuard(
                context,
                materials.publishMaterialGeneration({
                  requestId: id,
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
                  },
                  citations: [
                    {
                      marker: 1n,
                      input: { kind: 'page', versionId: doc.version!.id },
                      blockOrdinal: 0,
                      quote: 'Practice source'
                    }
                  ]
                })
              )
            })
          );
          const versionId = yield* executeAdmitted(publisher, 'practice-generate', {
            id: event.slotId
          });
          const publication = decodedEvents(context, 'MaterialPublished').find(
            (value) => value.causationId === event.slotId
          );

          assert.ok(publication, 'wrong publication');

          assert.strictEqual(
            yield* executeAdmitted(practicePublicationWorkflow, 'attach-practice', {
              event: publication
            }),
            true
          );
          assert.strictEqual(
            yield* executeAdmitted(practicePublicationWorkflow, 'attach-practice-again', {
              event: publication
            }),
            true
          );
          const snapshot = yield* learning.practice({ projectId: project.id });
          const ready = snapshot.slots.find((slot) => slot.slotId === event.slotId)!;

          assert.strictEqual(ready.versionId, versionId);
          const attempt = yield* learning.attempt(ready.attemptId!);

          assert.strictEqual(attempt.practiceSlotId, ready.slotId);
          const question = attempt.questions[0]!;

          assert.ok('choices' in question, 'wrong question kind');

          assert.ok(
            (yield* Effect.flip(
              learning.answerQuestion({
                attemptId: ready.attemptId!,
                questionId: question.id,
                answer: { type: 'choice', choiceIds: [question.choices[0]!.id] }
              })
            )).kind === 'invalid_input'
          );

          yield* learning.answerPracticeQuestion({
            slotId: ready.slotId,
            answer: { type: 'choice', choiceIds: [question.choices[0]!.id] }
          });
          yield* learning.answerPracticeQuestion({
            slotId: ready.slotId,
            answer: { type: 'choice', choiceIds: [question.choices[0]!.id] }
          });
          assert.ok(
            (yield* Effect.flip(
              learning.answerPracticeQuestion({
                slotId: ready.slotId,
                answer: { type: 'choice', choiceIds: [question.choices[1]!.id] }
              })
            )).kind === 'invalid_input'
          );
          assert.throws(() =>
            db
              .delete(s.material_quiz_selections)
              .where(eq(s.material_quiz_selections.attempt_id, ready.attemptId!))
              .run()
          );
          const refilled = yield* learning.practice({ projectId: project.id });

          expect(refilled.slots.map((slot) => slot.kind)).toStrictEqual(['choice', 'open']);
          assert.strictEqual(db.select().from(s.material_quiz_attempts).all().length, 1);
          assert.strictEqual(
            db
              .select()
              .from(s.workflowEvents)
              .all()
              .filter((row) => row.type === 'PracticeSlotRequested').length,
            5
          );
          yield* learning.finishQuiz({ attemptId: ready.attemptId! });
          yield* learning.stopPractice({ projectId: project.id });
          yield* learning.startPractice({
            projectId: project.id,
            inputs: [{ kind: 'page', versionId: doc.version!.id }]
          });
          const replay = yield* learning.answerPracticeQuestion({
            slotId: ready.slotId,
            answer: { type: 'choice', choiceIds: [question.choices[0]!.id] }
          });

          assert.ok(replay.status === 'completed');
          assert.strictEqual(replay.id, ready.attemptId);
          assert.ok(
            (yield* Effect.flip(
              learning.answerPracticeQuestion({
                slotId: ready.slotId,
                answer: { type: 'choice', choiceIds: [question.choices[1]!.id] }
              })
            )).kind === 'invalid_input'
          );
          const manualOutput = yield* materials.create({
            projectId: project.id,
            title: 'Manual diagram',
            content: {
              kind: 'flashcards',
              cards: [{ front: 'flowchart TD\nA-->B', back: 'Answer' }]
            }
          });
          const manual = {
            type: 'MaterialPublished' as const,
            eventId: 'manual',
            correlationId: 'manual',
            causationId: null,
            inputVersion: 1,
            depth: 0,
            projectId: project.id,
            materialId: manualOutput.id,
            materialVersionId: manualOutput.version.id
          };

          assert.strictEqual(
            yield* executeAdmitted(practicePublicationWorkflow, 'manual-practice', {
              event: manual
            }),
            false
          );
        })
      )
    );
  }
);
