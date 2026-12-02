import type { SourceId, WorkflowEvent } from '@study/contracts';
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
import type { SQL } from '@study/db';
import * as tables from '@study/db';
import {
  Database,
  cancelExecution,
  WorkflowControl,
  workflowStore,
  dispatchPending
} from '@study/server';
import type { AgentsConfig } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';
import type { MessageStorage, Sharding } from 'effect/cluster';
import { WorkflowEngine } from 'effect/workflow';

import { replyAgent } from '#server/features/notes/agents/reply';
import { Notes } from '#server/features/notes/service/index';
import { Sources } from '#server/features/sources/service/index';
import {
  sourceIngestionHandler,
  sourceIngestionWorkflow
} from '#server/features/sources/workflows/index';
import { createUnregisteredSource } from '#testing/source';
import { executeAdmitted } from '#testing/workflow-admission';
import {
  awaitReply,
  decodedEvents,
  findEvent,
  mockModel,
  testAgents,
  testWorkflowEngine
} from '#testing/workflow-engine';

import {
  noteAttachmentWakeHandler,
  noteAttachmentWakeRegistration,
  noteAttachmentWakeWorkflow
} from './attachment-wake.ts';
import { noteDeletionWorkflow, noteDeletionHandler } from './deletion.ts';
import { noteReplyHandler, noteReplyRegistration, noteReplyWorkflow } from './reply.ts';

test.server.stable(
  'indexed source wakes the dispatched reply using its persisted receipt',
  async ({ feature, createAiMock, assert: assertions, expect }) => {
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
    const model = mockModel(mock);
    const { context, run } = await feature(
      readinessServices((tier, call) => {
        calls++;

        return model(tier, call);
      }, Layer.empty)
    );
    const event = <T extends WorkflowEvent['type']>(
      type: T,
      where: (event: Extract<WorkflowEvent, { type: T }>) => boolean = () => true
    ) => findEvent(assert, context, type, where);
    /** Dispatch the pending reply for `requestId` and resolve its event and execution. */
    const dispatchedReply = (requestId: string) =>
      Effect.gen(function* () {
        yield* dispatchPending(context, noteReplyRegistration.triggers, Date.now());
        const generation = event(
          'NoteGenerationRequested',
          (item) => item.correlationId === requestId
        );

        return { generation, executionId: (yield* receiptFor(generation.eventId)).executionId };
      });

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
          const receipt = yield* conversationReplyReceipt;
          const generation = event(
            'NoteGenerationRequested',
            (item) => item.eventId === receipt.eventId
          );

          yield* suspendReply(receipt.executionId, generation);
          assert.strictEqual(calls, 0);
          yield* executeAdmitted(sourceIngestionWorkflow, 'ingestion', {
            event: event('SourceProcessingRequested')
          });
          const indexed = event('SourceIndexed');

          yield* dispatchPending(
            context,
            noteAttachmentWakeRegistration.triggers.filter(
              (trigger) => trigger.event === 'SourceIndexed'
            ),
            Date.now()
          );
          yield* executeAdmitted(
            noteAttachmentWakeWorkflow,
            (yield* receiptFor(indexed.eventId)).executionId,
            { event: indexed }
          );
          yield* executeAdmitted(noteReplyWorkflow, receipt.executionId, {
            event: generation
          });
          assert.strictEqual(calls, 1);
          const snapshot = JSON.parse((yield* replyRequest(request.requestId))!.snapshot);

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
          yield* executeAdmitted(sourceIngestionWorkflow, 'early-ingestion', {
            event: event('SourceProcessingRequested', (item) => item.sourceId === earlySource.id)
          });
          yield* executeAdmitted(noteAttachmentWakeWorkflow, 'early-wake', {
            event: event('SourceIndexed', (item) => item.sourceId === earlySource.id)
          });
          const early = yield* dispatchedReply(earlyRequest.requestId);

          yield* executeAdmitted(noteReplyWorkflow, early.executionId, {
            event: early.generation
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

          yield* Effect.flip(
            executeAdmitted(sourceIngestionWorkflow, 'early-failure-ingestion', {
              event: event('SourceProcessingRequested', (item) => item.sourceId === failedSource.id)
            })
          );
          yield* executeAdmitted(noteAttachmentWakeWorkflow, 'early-failure-wake', {
            event: event('SourceProcessingFailed', (item) => item.sourceId === failedSource.id)
          });
          const failed = yield* dispatchedReply(failedRequest.requestId);
          const earlyFailure = yield* Effect.flip(
            executeAdmitted(noteReplyWorkflow, failed.executionId, { event: failed.generation })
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
            yield* assertInvalidationResumesReply(mode);
          }

          function* assertInvalidationResumesReply(
            mode:
              | 'delete'
              | 'replace'
              | 'reprocess'
              | 'unsupported'
              | 'later-pending'
              | 'ready-reference'
          ) {
            const nextNote = yield* notes.createNote({
              project: project.id,
              title: mode
            });
            const nextSource = yield* createUnregisteredSource({
              projectId: project.id,
              name: mode === 'unsupported' ? 'unknown.bin' : 'next.txt',
              bytes: new Uint8Array([0, 1, 2, 3])
            });
            const ingestion = () =>
              event('SourceProcessingRequested', (item) => item.sourceId === nextSource.id);
            const blocker = ['later-pending', 'ready-reference'].includes(mode)
              ? yield* createUnregisteredSource({
                  projectId: project.id,
                  name: 'blocker.txt',
                  bytes: new TextEncoder().encode('blocked')
                })
              : undefined;

            if (mode === 'ready-reference') {
              yield* executeAdmitted(sourceIngestionWorkflow, 'ready-reference-source', {
                event: ingestion()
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
            const next = yield* dispatchedReply(nextRequest.requestId);

            yield* suspendReply(next.executionId, next.generation);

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
              assert.strictEqual(yield* replyRequest(nextRequest.requestId), undefined);

              return;
            }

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
              yield* Effect.flip(
                executeAdmitted(sourceIngestionWorkflow, `ingestion-${mode}`, {
                  event: ingestion()
                })
              );
            }

            const wake = decodedEvents(context).findLast(isWakeFor(nextSource.id));

            assert.ok(wake, 'missing wake');
            yield* executeAdmitted(noteAttachmentWakeWorkflow, `wake-${mode}`, {
              event: wake
            });
            yield* awaitReply(noteReplyWorkflow, next.executionId, 'Complete');
            const error = yield* Effect.flip(
              executeAdmitted(noteReplyWorkflow, next.executionId, { event: next.generation })
            );

            assert.ok(error.kind === 'invalid_input');
            assert.strictEqual(calls, 2);
            assert.strictEqual(yield* replyRequest(nextRequest.requestId), undefined);
          }
        })
      )
    );
  }
);

test.server.stable(
  'a pending reply survives reopening and protects its source until raw note deletion',
  async ({ feature, createAiMock, assert: assertions }) => {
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
    const host = await feature(readinessServices(mockModel(mock), control));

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
          const receipt = yield* conversationReplyReceipt;
          const event = findEvent(
            assert,
            context,
            'NoteGenerationRequested',
            (item) => item.eventId === receipt.eventId
          );

          yield* suspendReply(receipt.executionId, event);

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
          yield* executeAdmitted(noteDeletionWorkflow, 'reopen-cleanup', {
            event: findEvent(
              assert,
              context,
              'NoteDeletionRequested',
              (event) => event.noteId === saved.noteId
            )
          });
          assert.ok(workflowStore(context).execution(saved.executionId)?.status === 'cancelled');
          assert.strictEqual(yield* sources.deleteSource({ id: saved.sourceId }), true);
          yield* executeAdmitted(noteAttachmentWakeWorkflow, 'reopen-wake', {
            event: findEvent(
              assert,
              context,
              'SourceDeleted',
              (event) => event.sourceId === saved.sourceId
            )
          });
          assert.strictEqual(yield* replyRequest(saved.request.requestId), undefined);
        })
      )
    );
  }
);

/** Source events that wake a reply blocked on that source's readiness. */
const wakeTypes = ['SourceDeleted', 'SourceProcessingRequested', 'SourceProcessingFailed'] as const;

/** Whether `item` is a wake event for `sourceId`. */
const isWakeFor =
  (sourceId: SourceId) =>
  (item: WorkflowEvent): item is Extract<WorkflowEvent, { type: (typeof wakeTypes)[number] }> =>
    wakeTypes.some((type) => type === item.type) &&
    'sourceId' in item &&
    item.sourceId === sourceId;

/** Notes and sources on the test workflow engine, with agents over `model` and `extra` controls. */
function readinessServices<Out, E, In>(
  model: AgentsConfig['model'],
  extra: Layer.Layer<Out, E, In>
) {
  return Layer.mergeAll(Notes.layer, Sources.layer, testAgents({ model }), extra).pipe(
    Layer.provideMerge(testWorkflowEngine)
  );
}

/** Start the reply without awaiting it and wait until it suspends on source readiness. */
const suspendReply = (
  executionId: string,
  event: Extract<WorkflowEvent, { type: 'NoteGenerationRequested' }>
) =>
  executeAdmitted(noteReplyWorkflow, executionId, { event }, { discard: true }).pipe(
    Effect.andThen(awaitReply(noteReplyWorkflow, executionId, 'Suspended'))
  );

const receipt = (where: SQL) =>
  Database.use(({ store }) =>
    Effect.sync(() => store.db.orm.select().from(tables.workflowReceipts).where(where).get()!)
  );

const receiptFor = (eventId: string) => receipt(eq(tables.workflowReceipts.eventId, eventId));

const conversationReplyReceipt = receipt(
  eq(tables.workflowReceipts.subscription, 'conversation-reply')
);

const replyRequest = (requestId: string) =>
  Database.use(({ store }) =>
    Effect.sync(() =>
      store.db.orm
        .select()
        .from(tables.note_reply_requests)
        .where(eq(tables.note_reply_requests.request_id, requestId))
        .get()
    )
  );
