import { defaultAgentRules } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Covers reply wake-up from indexed-source receipts and confirms pending replies     │
 * │ survive database reopen and are invalidated when their context is deleted.               │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Reopens the database to verify persisted readiness receipts wake pending replies.      │
 * │ - Asserts durable effects against persisted state and replay behavior.                   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite drives the native workflow engine with persisted test state; it does not       │
 * │ replace production activities.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { eq } from '@study/db';
import * as tables from '@study/db';
import type { ServerContext } from '@study/server';
import {
  agentsLayer,
  Database,
  normalizeError,
  WorkflowConfiguration,
  cancelExecution,
  WorkflowControl,
  decodeEvent,
  workflowStore,
  dispatchPending
} from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Option } from 'effect';
import type { Schema } from 'effect';
import type { MessageStorage, Sharding } from 'effect/cluster';
import { WorkflowEngine } from 'effect/workflow';
import type { Workflow } from 'effect/workflow';

import { replyAgent } from '#server/features/notes/agents/reply';
import { Notes } from '#server/features/notes/service/index';
import { Sources } from '#server/features/sources/service/index';
import {
  sourceIngestionHandler,
  sourceIngestionWorkflow
} from '#server/features/sources/workflows/index';
import { createUnregisteredSource } from '#testing/source';
import { withTestAdmission } from '#testing/workflow-admission';
import { testWorkflowEngine } from '#testing/workflow-engine';

import { noteDeletionWorkflow, noteDeletionHandler } from './deletion.ts';
import {
  noteReplyHandler,
  noteReplyWorkflow,
  noteReplyRegistration,
  noteAttachmentWakeHandler,
  noteAttachmentWakeWorkflow,
  noteAttachmentWakeRegistration
} from './index.ts';

test.server.stable(
  'indexed source wakes the dispatched reply using its persisted receipt',
  async ({ feature, createAiMock, assert: assertions, pollUntil, expect }) => {
    const assert: test.Assert = assertions;

    let calls = 0;
    using mock = createAiMock();

    mock.next(replyAgent, {
      input: {
        messages: [
          { role: 'user', content: 'Question' },
          { role: 'user', content: '\nPreferences: {"detail":"balanced"}' }
        ]
      },
      output: 'Answer'
    });
    mock.next(replyAgent, {
      input: {
        messages: [
          { role: 'user', content: 'Root' },
          { role: 'user', content: 'Question' },
          { role: 'user', content: '\nPreferences: {"detail":"balanced"}' }
        ]
      },
      output: 'Answer'
    });
    const { context, run } = await feature(
      readinessServices(
        agentsLayer({
          model: (tier, call) => {
            calls++;

            return mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError));
          },
          language: 'en',
          rules: Effect.succeed(defaultAgentRules),
          searchSources: () => Effect.succeed([])
        })
      )
    );

    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const notes = yield* Notes;
          const sources = yield* Sources;
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.register(noteReplyWorkflow, noteReplyHandler);
          yield* engine.register(noteAttachmentWakeWorkflow, noteAttachmentWakeHandler);
          yield* engine.register(sourceIngestionWorkflow, sourceIngestionHandler);
          const project = context.db.orm
            .insert(tables.projects)
            .values({ name: 'P', created_at: 1n, updated_at: 1n })
            .returning()
            .get();
          const note = yield* notes.createNote({
            project: project.id,
            title: 'Chat'
          });
          const source = yield* createUnregisteredSource({
            projectId: project.id,
            name: 'note.txt',
            bytes: new TextEncoder().encode('Hello')
          });

          yield* notes.postMessage({
            noteId: note.id,
            text: 'Question',
            sourceIds: [source.id]
          });
          const request = yield* notes.requestReply({ noteId: note.id });

          assert.strictEqual(
            (yield* notes.replyReadiness({ requestId: request.requestId })).length,
            1
          );
          assert.strictEqual(
            yield* dispatchPending(context, noteReplyRegistration.triggers, Date.now()),
            1
          );
          const receipt = context.db.orm
            .select()
            .from(tables.workflowReceipts)
            .where(eq(tables.workflowReceipts.subscription, 'conversation-reply'))
            .get()!;
          const generation = decodeEvent(
            context.db.orm
              .select()
              .from(tables.workflowEvents)
              .where(eq(tables.workflowEvents.eventId, receipt.eventId))
              .get()!.payload
          );

          assertEventType({ assert }, generation, 'NoteGenerationRequested', 'wrong event');

          yield* executeAdmitted(
            context,
            noteReplyWorkflow,
            receipt.executionId,
            { event: generation },
            true
          );
          const result = yield* pollUntil(
            engine.poll(noteReplyWorkflow, receipt.executionId),
            Option.isSome,
            { attempts: 500, interval: '10 millis', message: 'Note reply did not start' }
          );

          assert.ok(result.value._tag === 'Suspended');
          assert.strictEqual(calls, 0);
          const sourceEvent = events(context).find(
            (event) => event.type === 'SourceProcessingRequested'
          );

          assertEventType({ assert }, sourceEvent, 'SourceProcessingRequested', 'missing event');

          yield* executeAdmitted(context, sourceIngestionWorkflow, 'ingestion', {
            event: sourceEvent
          });
          const indexed = events(context).find((event) => event.type === 'SourceIndexed');

          assertEventType({ assert }, indexed, 'SourceIndexed', 'missing index event');

          yield* dispatchPending(
            context,
            noteAttachmentWakeRegistration.triggers.filter(
              (trigger) => trigger.event === 'SourceIndexed'
            ),
            Date.now()
          );
          const wakeReceipt = context.db.orm
            .select()
            .from(tables.workflowReceipts)
            .where(eq(tables.workflowReceipts.eventId, indexed.eventId))
            .get()!;

          yield* executeAdmitted(context, noteAttachmentWakeWorkflow, wakeReceipt.executionId, {
            event: indexed
          });
          yield* executeAdmitted(context, noteReplyWorkflow, receipt.executionId, {
            event: generation
          });
          assert.strictEqual(calls, 1);
          const row = context.db.orm
            .select()
            .from(tables.note_reply_requests)
            .where(eq(tables.note_reply_requests.request_id, request.requestId))
            .get()!;
          const snapshot = JSON.parse(row.snapshot);

          assert.strictEqual(snapshot.pendingAttachments, undefined);
          assert.strictEqual(snapshot.messages[0].attachments.length, 1);

          const earlyNote = yield* notes.createNote({
            project: project.id,
            title: 'Early'
          });
          const earlySource = yield* createUnregisteredSource({
            projectId: project.id,
            name: 'early.txt',
            bytes: new TextEncoder().encode('Early')
          });

          const root = yield* notes.postMessage({
            noteId: earlyNote.id,
            text: 'Root',
            sourceIds: [earlySource.id]
          });
          const threadRoot = root.parts[0]!.id;

          yield* notes.postMessage({
            noteId: earlyNote.id,
            text: 'Question',
            threadRoot
          });
          const earlyRequest = yield* notes.requestReply({
            noteId: earlyNote.id,
            threadRoot
          });
          const earlySnapshot = yield* notes.replySnapshot({
            requestId: earlyRequest.requestId
          });

          assert.strictEqual(earlySnapshot.pendingAttachments?.[0]?.partId, threadRoot);
          const earlyIngestion = events(context).find(
            (item) => item.type === 'SourceProcessingRequested' && item.sourceId === earlySource.id
          );

          assertEventType(
            { assert },
            earlyIngestion,
            'SourceProcessingRequested',
            'missing ingestion'
          );

          yield* executeAdmitted(context, sourceIngestionWorkflow, 'early-ingestion', {
            event: earlyIngestion
          });
          const earlyIndex = events(context).find(
            (item) => item.type === 'SourceIndexed' && item.sourceId === earlySource.id
          );

          assertEventType({ assert }, earlyIndex, 'SourceIndexed', 'missing index');

          yield* executeAdmitted(context, noteAttachmentWakeWorkflow, 'early-wake', {
            event: earlyIndex
          });
          yield* dispatchPending(context, noteReplyRegistration.triggers, Date.now());
          const earlyEventRow = context.db.orm
            .select()
            .from(tables.workflowEvents)
            .where(eq(tables.workflowEvents.correlationId, earlyRequest.requestId))
            .get()!;
          const earlyEvent = decodeEvent(earlyEventRow.payload);

          assertEventType({ assert }, earlyEvent, 'NoteGenerationRequested', 'wrong event');

          const earlyReceipt = context.db.orm
            .select()
            .from(tables.workflowReceipts)
            .where(eq(tables.workflowReceipts.eventId, earlyEvent.eventId))
            .get()!;

          yield* executeAdmitted(context, noteReplyWorkflow, earlyReceipt.executionId, {
            event: earlyEvent
          });
          assert.strictEqual(calls, 2);

          const failedNote = yield* notes.createNote({
            project: project.id,
            title: 'Early failure'
          });
          const failedSource = yield* createUnregisteredSource({
            projectId: project.id,
            name: 'bad.bin',
            bytes: new Uint8Array([0, 1, 2])
          });

          yield* notes.postMessage({
            noteId: failedNote.id,
            text: 'Question',
            sourceIds: [failedSource.id]
          });
          const failedRequest = yield* notes.requestReply({ noteId: failedNote.id });
          const failedIngestion = events(context).find(
            (item) => item.type === 'SourceProcessingRequested' && item.sourceId === failedSource.id
          );

          assertEventType(
            { assert },
            failedIngestion,
            'SourceProcessingRequested',
            'missing ingestion'
          );

          yield* Effect.flip(
            executeAdmitted(context, sourceIngestionWorkflow, 'early-failure-ingestion', {
              event: failedIngestion
            })
          );
          const failureNotice = events(context).find(
            (item) => item.type === 'SourceProcessingFailed' && item.sourceId === failedSource.id
          );

          assertEventType(
            { assert },
            failureNotice,
            'SourceProcessingFailed',
            'missing failure notice'
          );

          yield* executeAdmitted(context, noteAttachmentWakeWorkflow, 'early-failure-wake', {
            event: failureNotice
          });
          yield* dispatchPending(context, noteReplyRegistration.triggers, Date.now());
          const failedRow = context.db.orm
            .select()
            .from(tables.workflowEvents)
            .where(eq(tables.workflowEvents.correlationId, failedRequest.requestId))
            .get()!;
          const failedEvent = decodeEvent(failedRow.payload);

          assert.ok(!(failedEvent.type !== 'NoteGenerationRequested'), 'wrong event');

          const failedReceipt = context.db.orm
            .select()
            .from(tables.workflowReceipts)
            .where(eq(tables.workflowReceipts.eventId, failedEvent.eventId))
            .get()!;
          const earlyFailure = yield* Effect.flip(
            executeAdmitted(context, noteReplyWorkflow, failedReceipt.executionId, {
              event: failedEvent
            })
          );

          assert.ok(earlyFailure.kind === 'invalid_input');
          assert.strictEqual(calls, 2);

          for (const mode of [
            'delete',
            'replace',
            'reprocess',
            'unsupported',
            'later-pending',
            'ready-reference'
          ] as const) {
            yield* assertInvalidationResumesReply({ assert, pollUntil, expect }, mode);
          }

          function* assertInvalidationResumesReply(
            {
              assert: assertions,
              pollUntil,
              expect
            }: Pick<test.server.Context, 'assert' | 'pollUntil' | 'expect'>,
            mode:
              | 'delete'
              | 'replace'
              | 'reprocess'
              | 'unsupported'
              | 'later-pending'
              | 'ready-reference'
          ) {
            const assert: test.Assert = assertions;

            const nextNote = yield* notes.createNote({
              project: project.id,
              title: mode
            });
            const nextSource = yield* createUnregisteredSource({
              projectId: project.id,
              name: mode === 'unsupported' ? 'unknown.bin' : 'next.txt',
              bytes: new Uint8Array([0, 1, 2, 3])
            });

            const blocker =
              mode === 'later-pending' || mode === 'ready-reference'
                ? yield* createUnregisteredSource({
                    projectId: project.id,
                    name: 'blocker.txt',
                    bytes: new TextEncoder().encode('blocked')
                  })
                : undefined;

            if (mode === 'ready-reference') {
              const ingestion = events(context).find(
                (item) =>
                  item.type === 'SourceProcessingRequested' && item.sourceId === nextSource.id
              );

              assertEventType(
                { assert },
                ingestion,
                'SourceProcessingRequested',
                'missing ingestion'
              );

              yield* executeAdmitted(context, sourceIngestionWorkflow, 'ready-reference-source', {
                event: ingestion
              });
            }

            yield* notes.postMessage({
              noteId: nextNote.id,
              text: 'Question',
              sourceIds: blocker
                ? mode === 'later-pending'
                  ? [blocker.id, nextSource.id]
                  : [nextSource.id, blocker.id]
                : [nextSource.id]
            });
            const nextRequest = yield* notes.requestReply({ noteId: nextNote.id });
            const captured = yield* notes.inspectReplySnapshot({
              requestId: nextRequest.requestId
            });

            yield* dispatchPending(context, noteReplyRegistration.triggers, Date.now());
            const eventRow = context.db.orm
              .select()
              .from(tables.workflowEvents)
              .where(eq(tables.workflowEvents.correlationId, nextRequest.requestId))
              .get()!;
            const nextEvent = decodeEvent(eventRow.payload);

            assert.ok(!(nextEvent.type !== 'NoteGenerationRequested'), 'wrong event');

            const nextReceipt = context.db.orm
              .select()
              .from(tables.workflowReceipts)
              .where(eq(tables.workflowReceipts.eventId, nextEvent.eventId))
              .get()!;

            yield* executeAdmitted(
              context,
              noteReplyWorkflow,
              nextReceipt.executionId,
              { event: nextEvent },
              true
            );
            const nextResult = yield* pollUntil(
              engine.poll(noteReplyWorkflow, nextReceipt.executionId),
              Option.isSome,
              { attempts: 500, interval: '10 millis', message: 'Next note reply did not start' }
            );

            assert.ok(nextResult.value._tag === 'Suspended');

            if (['delete', 'later-pending', 'ready-reference'].includes(mode)) {
              assert.ok(
                (yield* Effect.flip(sources.deleteSource({ id: nextSource.id }))).kind ===
                  'invalid_input'
              );
              expect(
                yield* notes.inspectReplySnapshot({ requestId: nextRequest.requestId })
              ).toStrictEqual(captured);
              yield* notes.deleteNote(nextNote.id);
              assert.strictEqual(yield* sources.deleteSource({ id: nextSource.id }), true);
              assert.strictEqual(calls, 2);
              assert.strictEqual(
                context.db.orm
                  .select()
                  .from(tables.note_reply_requests)
                  .where(eq(tables.note_reply_requests.request_id, nextRequest.requestId))
                  .get(),
                undefined
              );

              return;
            }

            yield* invalidateSource({ assert, expect });

            function* invalidateSource({
              assert: assertions,
              expect
            }: Pick<test.server.Context, 'assert' | 'expect'>) {
              const assert: test.Assert = assertions;

              if (mode === 'replace')
                yield* sources.replaceSource({
                  id: nextSource.id,
                  expectedRevision: 1,
                  name: 'new.txt',
                  bytes: new TextEncoder().encode('new')
                });

              if (mode === 'reprocess') {
                yield* sources.requestSourceProcessing({
                  id: nextSource.id,
                  expectedRevision: 1
                });
                const replacement = yield* sources.sourceProcessing(nextSource.id);
                const accepted = captured.pendingAttachments![0]!;

                assert.strictEqual(BigInt(replacement.revision), accepted.inputRevision);
                assert.notStrictEqual(replacement.requestId, accepted.requestId);
                expect(
                  yield* notes.inspectReplySnapshot({ requestId: nextRequest.requestId })
                ).toStrictEqual(captured);
              }

              if (mode === 'unsupported') {
                const ingestion = events(context).find(
                  (item) =>
                    item.type === 'SourceProcessingRequested' && item.sourceId === nextSource.id
                );

                assertEventType(
                  { assert },
                  ingestion,
                  'SourceProcessingRequested',
                  'missing ingestion'
                );

                yield* Effect.flip(
                  executeAdmitted(context, sourceIngestionWorkflow, `ingestion-${mode}`, {
                    event: ingestion
                  })
                );
              }
            }

            const wake = context.db.orm
              .select()
              .from(tables.workflowEvents)
              .all()
              .filter((row) => row.payload !== '{}')
              .map((item) => decodeEvent(item.payload))
              .findLast(
                (item) =>
                  'sourceId' in item &&
                  item.sourceId === nextSource.id &&
                  (item.type === 'SourceDeleted' ||
                    item.type === 'SourceProcessingRequested' ||
                    item.type === 'SourceProcessingFailed')
              );

            assertWakeEvent({ assert }, wake);

            yield* executeAdmitted(context, noteAttachmentWakeWorkflow, `wake-${mode}`, {
              event: wake
            });
            yield* assertReplyCompleted({ pollUntil });

            function* assertReplyCompleted({ pollUntil }: Pick<test.server.Context, 'pollUntil'>) {
              yield* pollUntil(
                engine.poll(noteReplyWorkflow, nextReceipt.executionId),
                (observed) => Option.isSome(observed) && observed.value._tag === 'Complete',
                {
                  attempts: 100,
                  interval: '10 millis',
                  message: `source invalidation must resume the blocked ${mode} reply`
                }
              );
            }

            const error = yield* Effect.flip(
              executeAdmitted(context, noteReplyWorkflow, nextReceipt.executionId, {
                event: nextEvent
              })
            );

            assert.ok(error.kind === 'invalid_input');
            assert.strictEqual(calls, 2);
            assert.strictEqual(
              context.db.orm
                .select()
                .from(tables.note_reply_requests)
                .where(eq(tables.note_reply_requests.request_id, nextRequest.requestId))
                .get(),
              undefined
            );
          }
        })
      )
    );
  }
);

test.server.stable(
  'a pending reply survives reopening and protects its source until raw note deletion',
  async ({ feature, createAiMock, pollUntil, assert: assertions }) => {
    const assert: test.Assert = assertions;

    using mock = createAiMock();
    const control = Layer.effect(
      WorkflowControl,
      Effect.gen(function* () {
        const { store } = yield* Database;
        const services = yield* Effect.context<
          WorkflowEngine.WorkflowEngine | MessageStorage.MessageStorage | Sharding.Sharding
        >();

        return {
          cancel: (input: Parameters<typeof cancelExecution>[2]) =>
            cancelExecution(store, [noteReplyWorkflow], input).pipe(Effect.provide(services))
        };
      })
    );
    const host = await feature(
      readinessServices(
        Layer.merge(
          agentsLayer({
            model: (tier, call) =>
              mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError)),
            language: 'en',
            rules: Effect.succeed(defaultAgentRules),
            searchSources: () => Effect.succeed([])
          }),
          control
        )
      )
    );

    const saved = await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const { store: context } = yield* Database;
          const notes = yield* Notes;
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.register(noteReplyWorkflow, noteReplyHandler);
          const project = context.db.orm
            .insert(tables.projects)
            .values({ name: 'P', created_at: 1n, updated_at: 1n })
            .returning()
            .get();
          const note = yield* notes.createNote({
            project: project.id,
            title: 'Chat'
          });
          const source = yield* createUnregisteredSource({
            projectId: project.id,
            name: 'pending.txt',
            bytes: new TextEncoder().encode('pending')
          });

          yield* notes.postMessage({
            noteId: note.id,
            text: 'Question',
            sourceIds: [source.id]
          });
          const request = yield* notes.requestReply({ noteId: note.id });

          yield* dispatchPending(context, noteReplyRegistration.triggers, Date.now());
          const receipt = context.db.orm
            .select()
            .from(tables.workflowReceipts)
            .where(eq(tables.workflowReceipts.subscription, 'conversation-reply'))
            .get()!;
          const event = decodeEvent(
            context.db.orm
              .select()
              .from(tables.workflowEvents)
              .where(eq(tables.workflowEvents.eventId, receipt.eventId))
              .get()!.payload
          );

          assertEventType({ assert }, event, 'NoteGenerationRequested', 'wrong event');

          yield* executeAdmitted(context, noteReplyWorkflow, receipt.executionId, { event }, true);
          const result = yield* pollUntil(
            engine.poll(noteReplyWorkflow, receipt.executionId),
            Option.isSome,
            { attempts: 500, interval: '10 millis', message: 'Note reply did not start' }
          );

          assert.ok(result.value._tag === 'Suspended');

          return {
            noteId: note.id,
            sourceId: source.id,
            request,
            event,
            executionId: receipt.executionId
          };
        })
      )
    );

    await host.reopen();
    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const { store: context } = yield* Database;
          const sources = yield* Sources;
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.register(noteReplyWorkflow, noteReplyHandler);
          yield* engine.register(noteAttachmentWakeWorkflow, noteAttachmentWakeHandler);
          assert.ok(
            (yield* Effect.flip(sources.deleteSource({ id: saved.sourceId }))).kind ===
              'invalid_input'
          );
          const notes = yield* Notes;

          assert.ok(yield* notes.inspectReplySnapshot({ requestId: saved.request.requestId }));
          yield* engine.register(noteDeletionWorkflow, noteDeletionHandler);
          yield* notes.deleteNote(saved.noteId);
          const cleanup = context.db.orm
            .select()
            .from(tables.workflowEvents)
            .all()
            .filter((row) => row.type === 'NoteDeletionRequested')
            .map((row) => decodeEvent(row.payload))
            .find(
              (event) => event.type === 'NoteDeletionRequested' && event.noteId === saved.noteId
            );

          assertEventType({ assert }, cleanup, 'NoteDeletionRequested', 'missing cleanup event');
          yield* executeAdmitted(context, noteDeletionWorkflow, 'reopen-cleanup', {
            event: cleanup
          });
          assert.ok(workflowStore(context).execution(saved.executionId)?.status === 'cancelled');
          assert.strictEqual(yield* sources.deleteSource({ id: saved.sourceId }), true);
          const deleted = events(context).find(
            (event) => event.type === 'SourceDeleted' && event.sourceId === saved.sourceId
          );

          assertEventType({ assert }, deleted, 'SourceDeleted', 'missing deletion');

          yield* executeAdmitted(context, noteAttachmentWakeWorkflow, 'reopen-wake', {
            event: deleted
          });
          assert.strictEqual(
            context.db.orm
              .select()
              .from(tables.note_reply_requests)
              .where(eq(tables.note_reply_requests.request_id, saved.request.requestId))
              .get(),
            undefined
          );
        })
      )
    );
  }
);

/** Decoded workflow events, skipping rows that carry no payload. */
const events = (context: ServerContext) =>
  context.db.orm
    .select()
    .from(tables.workflowEvents)
    .all()
    .filter((row) => row.payload !== '{}')
    .map((row) => decodeEvent(row.payload));

/** Admits `payload` and executes `workflow` for it on the test engine, as dispatch would. */
function executeAdmitted<
  Name extends string,
  P extends Workflow.AnyStructSchema,
  S extends Schema.Top,
  E extends Schema.Top,
  const Discard extends boolean = false
>(
  context: ServerContext,
  workflow: Workflow.Workflow<Name, P, S, E>,
  executionId: string,
  payload: P['Type'],
  discard?: Discard
) {
  return withTestAdmission(
    context,
    workflow,
    executionId,
    payload,
    WorkflowEngine.WorkflowEngine.use((engine) =>
      engine.execute(workflow, { executionId, payload, discard })
    )
  );
}

/** Notes and sources on the test workflow engine, with `extra` agents or controls over them. */
function readinessServices<Out, E, In>(extra: Layer.Layer<Out, E, In>) {
  return Layer.mergeAll(
    Notes.layer,
    Sources.layer,
    Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('test') }),
    extra
  ).pipe(Layer.provideMerge(testWorkflowEngine));
}

function assertEventType<T extends ReturnType<typeof decodeEvent>['type']>(
  { assert: assertions }: Pick<test.server.Context, 'assert'>,
  event: ReturnType<typeof decodeEvent> | undefined,
  type: T,
  message: string
): asserts event is Extract<ReturnType<typeof decodeEvent>, { type: T }> {
  const assert: test.Assert = assertions;

  assert.ok(event && event.type === type, message);
}

function assertWakeEvent(
  { assert: assertions }: Pick<test.server.Context, 'assert'>,
  event: ReturnType<typeof decodeEvent> | undefined
): asserts event is Extract<
  ReturnType<typeof decodeEvent>,
  { type: 'SourceDeleted' | 'SourceProcessingRequested' | 'SourceProcessingFailed' }
> {
  const assert: test.Assert = assertions;

  assert.ok(
    event &&
      (event.type === 'SourceDeleted' ||
        event.type === 'SourceProcessingRequested' ||
        event.type === 'SourceProcessingFailed'),
    'missing wake'
  );
}
