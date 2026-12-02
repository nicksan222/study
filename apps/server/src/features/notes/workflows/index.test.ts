/** @file Checks reply workflow checkpointing and rejects stale note context or citations absent from captured evidence. */

import type { messageVersionSchema, WorkflowEvent } from '@study/contracts';
import { blockIdSchema, defaultAgentRules, defaultWorkspacePreferences } from '@study/contracts';
import { sql } from '@study/db';
import * as s from '@study/db';
import { agentsLayer, WorkflowConfiguration } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { Notes } from '#server/features/notes/service/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import { chatGptPeer, eventsResponse } from '#server/platform/ai/test-support';
import { document, meta, paragraph } from '#testing/page-document';
import { textResponseEvents, toolResponseEvents } from '#testing/responses';
import { executeAdmitted } from '#testing/workflow-admission';
import { decodedEvents, testWorkflowEngine } from '#testing/workflow-engine';

import { noteReplyHandler, noteReplyWorkflow } from './index.ts';

test.server.stable(
  'reply checkpoints plain output and fences stale context and fabricated citations',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    let calls = 0;
    let output = 'A plain answer';
    let toolCall = false;
    const bodies: string[] = [];
    let duringCall: (() => Promise<void>) | undefined;
    let duringModelResolution: (() => Promise<void>) | undefined;
    let duringLanguageResolution: (() => Promise<void>) | undefined;
    let duringToolCall: (() => Promise<void>) | undefined;
    const respond = async (_: Request, body: string) => {
      bodies.push(body);
      calls++;

      if (toolCall) {
        toolCall = false;
        const action = duringToolCall;

        duringToolCall = undefined;
        await action?.();

        return eventsResponse(
          toolResponseEvents({
            type: 'function_call',
            id: 'item1',
            call_id: 'call1',
            name: 'sources',
            arguments: '{"query":"alpha"}'
          })
        );
      }

      const action = duringCall;

      duringCall = undefined;
      await action?.();

      return eventsResponse(textResponseEvents(output));
    };

    await chatGptPeer(respond, async (model) => {
      const host = await feature(
        noteReplyWorkflow.toLayer(noteReplyHandler).pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              Notes.layer,
              Sources.layer,
              Pages.layer,
              Settings.layer,
              Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('test') }),
              agentsLayer({
                rules: Effect.succeed(defaultAgentRules),
                model: () =>
                  Effect.promise(async () => {
                    const action = duringModelResolution;

                    duringModelResolution = undefined;
                    await action?.();

                    return model;
                  }),
                language: Effect.promise(async () => {
                  const action = duringLanguageResolution;

                  duringLanguageResolution = undefined;
                  await action?.();

                  return 'en';
                }),
                searchSources: () => Effect.succeed([])
              })
            )
          ),
          Layer.provideMerge(testWorkflowEngine)
        )
      );
      const { run } = host;
      let notes = await host.use(Notes);
      const requested = () => {
        const event = decodedEvents(host.context).at(-1);

        assertEventType({ assert }, event, 'NoteGenerationRequested', 'wrong event');

        return event;
      };
      const versionOf = (id: typeof s.message_versions.$inferSelect.id) =>
        host.context.db.orm
          .select()
          .from(s.message_versions)
          .all()
          .find((v) => v.id === id);
      const project = host.context.db.orm
        .insert(s.projects)
        .values({ name: 'P', created_at: 1n, updated_at: 1n })
        .returning()
        .get();
      const note = await notes.createNote({ project: project.id, title: 'Chat' });
      const post = () => notes.postMessage({ noteId: note.id, text: 'Question' });
      const request = async (detail?: 'brief' | 'balanced' | 'detailed') => {
        await notes.requestReply({ noteId: note.id, preferences: { detail } });

        return requested();
      };
      const execute = (event: Awaited<ReturnType<typeof request>>, id: string) =>
        run(executeAdmitted(noteReplyWorkflow, id, { event }));
      const cancel = (id: string) =>
        run(
          WorkflowEngine.WorkflowEngine.use((engine) =>
            engine.interruptUnsafe(noteReplyWorkflow, id)
          )
        );

      await run(
        Effect.flatMap(Settings, (settings) =>
          settings.saveWorkspacePreferences({
            ...defaultWorkspacePreferences,
            defaultAiDetail: 'detailed'
          })
        )
      );
      const first = await post();
      const stale = await request();

      await notes.deleteMessage(stale.messageId);
      await expect(execute(stale, 'stale')).rejects.toSatisfy(() => true);
      assert.strictEqual(calls, 0);
      const resolverRace = await request();

      duringModelResolution = async () => {
        await notes.deleteMessage(resolverRace.messageId);
      };
      await expect(execute(resolverRace, 'model-resolution-race')).rejects.toSatisfy(() => true);
      assert.strictEqual(
        calls,
        0,
        'stale context must not reach the provider after model resolution'
      );
      const languageRace = await request();

      duringLanguageResolution = async () => {
        await notes.deleteMessage(languageRace.messageId);
      };
      await expect(execute(languageRace, 'language-resolution-race')).rejects.toSatisfy(() => true);
      assert.strictEqual(
        calls,
        0,
        'stale context must not reach the provider after language resolution'
      );
      const current = await request('brief');

      await expect(execute({ ...current, messageId: first.id }, 'wrong-target')).rejects.toSatisfy(
        () => true
      );
      await notes.replySnapshot({ requestId: current.requestId });

      await execute(current, 'replay');
      assert.strictEqual(calls, 1);
      expect(bodies[0]!).toMatch(/detail.*brief/);
      await host.reopen();
      notes = await host.use(Notes);
      await execute(current, 'replay');
      assert.strictEqual(calls, 1);
      assert.ok(versionOf(current.versionId)?.text === 'A plain answer');
      const reanswer = await notes.reanswer({ messageId: current.messageId });
      const reanswerEvent = requested();

      output = 'Another answer';
      await execute(reanswerEvent, 'reanswer');
      const answered = await notes.message(current.messageId);

      assert.strictEqual(reanswer.messageId, current.messageId);
      assert.strictEqual(answered.versions.length, 2);
      assert.ok(latestVersion({ assert }, answered.versions).text === 'Another answer');
      const rewrite = await notes.rewriteMessage({
        messageId: current.messageId,
        origin: 'instruction',
        instruction: 'Use bullet points'
      });
      const rewriteEvent = requested();

      output = 'Rewritten answer';
      const beforeRewrite = calls;

      await execute(rewriteEvent, 'rewrite');
      assert.strictEqual(calls, beforeRewrite + 1);
      await host.reopen();
      notes = await host.use(Notes);
      await execute(rewriteEvent, 'rewrite');
      assert.strictEqual(calls, beforeRewrite + 1);
      const rewritten = await notes.message(current.messageId);

      assert.strictEqual(rewrite.messageId, current.messageId);
      assert.ok(latestVersion({ assert }, rewritten.versions).origin === 'instruction');
      assert.ok(latestVersion({ assert }, rewritten.versions).instruction === 'Use bullet points');
      expect(bodies.at(-1)!).toMatch(/Another answer/);
      assert.strictEqual(bodies.at(-1)!.match(/Use bullet points/g)?.length, 1);
      expect(bodies.at(-1)!).not.toMatch(/Preferences: \{\}/);
      expect(bodies.at(-1)!).toMatch(/detail.*detailed/);
      const userRewrite = await notes.rewriteMessage({ messageId: first.id, origin: 'summarize' });
      const userEvent = requested();

      output = 'Short question';
      await execute(userEvent, 'rewrite-user');
      expect(bodies.at(-1)!).not.toMatch(/Preferences: \{\}/);
      const userResult = await notes.message(first.id);

      assert.ok(latestVersion({ assert }, userResult.versions).origin === 'summarize');
      assert.strictEqual(userResult.activeVersionId, userRewrite.versionId);
      const oldRequest = await notes.rewriteMessage({
        messageId: current.messageId,
        origin: 'improve'
      });
      const oldEvent = requested();

      const newer = await notes.rewriteMessage({
        messageId: current.messageId,
        origin: 'improve',
        instruction: 'Be clear'
      });

      assert.notStrictEqual(oldRequest.versionId, newer.versionId);
      const callsBeforeOld = calls;

      await expect(execute(oldEvent, 'superseded')).rejects.toSatisfy(() => true);
      assert.strictEqual(calls, callsBeforeOld);
      const newerEvent = requested();

      await notes.editMessage({ messageId: current.messageId, text: 'Manual edit' });
      await expect(execute(newerEvent, 'manual-edit')).rejects.toSatisfy(() => true);
      assert.strictEqual(calls, callsBeforeOld);
      output = 'A plain answer';
      await post();
      const racing = await request();

      duringCall = async () => {
        await notes.deleteMessage(racing.messageId);
      };
      await expect(execute(racing, 'race')).rejects.toSatisfy(() => true);
      output = 'Fake [1]';
      const fake = await request();

      await expect(execute(fake, 'fake')).rejects.toSatisfy(() => true);
      expect(bodies.at(-1)!).toMatch(/Manual edit/);
      expect(bodies.at(-1)!).toMatch(/"role":"assistant"/);
      expect(bodies.at(-1)!).toMatch(/"role":"user"/);
      assert.strictEqual(versionOf(fake.versionId)?.status, undefined);
      const retryAfterInvalidOutput = await request();

      assert.notStrictEqual(retryAfterInvalidOutput.requestId, fake.requestId);
      const groundedNote = await notes.createNote({ project: project.id, title: 'Grounded' });
      const source = host.context.db.orm
        .insert(s.sources)
        .values({
          project_id: project.id,
          origin: 'attachment',
          kind: 'text',
          mime: 'text/plain',
          name: 'notes',
          size_bytes: 1n,
          sha256: Buffer.alloc(32),
          created_at: 1n
        })
        .returning()
        .get();
      /** Commits one extracted paragraph snapshot and points the source's revision 1 at it. */
      const evidence = (text: string, page: number) => {
        const snapshot = host.context.db.orm
          .insert(s.content_snapshots)
          .values({
            source_id: source.id,
            extractor_version: 1n,
            meta: JSON.stringify(meta),
            created_at: BigInt(page)
          })
          .returning()
          .get();

        host.context.db.orm
          .insert(s.blocks)
          .values({
            document_id: snapshot.id,
            ordinal: 0n,
            kind: 'paragraph',
            editing_id: Schema.decodeUnknownSync(blockIdSchema)(crypto.randomUUID()),
            content: JSON.stringify({
              type: 'paragraph',
              inlines: [{ type: 'text', text, marks: [] }]
            }),
            text,
            anchor: JSON.stringify({ type: 'page', page })
          })
          .run();
        host.context.db.orm
          .insert(s.source_extraction_revisions)
          .values({ source_id: source.id, revision: 1n, snapshot_id: snapshot.id })
          .run();

        return snapshot;
      };

      host.context.db.orm
        .insert(s.source_snapshots)
        .values({
          source_id: source.id,
          revision: 1n,
          bytes: Buffer.from([1]),
          kind: 'text',
          mime: 'text/plain'
        })
        .run();
      const old = evidence('alpha old evidence', 1);

      host.context.db.orm
        .insert(s.source_processing)
        .values({
          source_id: source.id,
          revision: 1n,
          request_id: 'old',
          published_request_id: 'old',
          document_id: old.id
        })
        .run();
      await notes.postMessage({
        noteId: groundedNote.id,
        text: 'Find alpha',
        sourceIds: [source.id]
      });
      await notes.requestReply({ noteId: groundedNote.id });
      const grounded = requested();

      const replacement = evidence('alpha new evidence', 2);

      host.context.db.orm.run(
        sql`UPDATE source_processing SET document_id = ${replacement.id} WHERE source_id = ${source.id}`
      );
      toolCall = true;
      output = 'Grounded [1]';
      await execute(grounded, 'grounded');
      expect(bodies.at(-1)!).toMatch(/alpha old evidence/);
      expect(bodies.at(-1)!).not.toMatch(/alpha new evidence/);

      await notes.postMessage({ noteId: groundedNote.id, text: 'One more alpha question' });

      await notes.requestReply({ noteId: groundedNote.id });
      const toolRace = requested();

      const callsBeforeToolRace = calls;

      toolCall = true;
      duringToolCall = async () => {
        await notes.deleteMessage(toolRace.messageId);
      };
      await expect(execute(toolRace, 'tool-step-race')).rejects.toSatisfy(() => true);
      assert.strictEqual(
        calls,
        callsBeforeToolRace + 1,
        'a stale tool round trip must not start another provider call'
      );

      await notes.postMessage({ noteId: groundedNote.id, text: 'Cancel this' });
      await notes.requestReply({ noteId: groundedNote.id });
      const cancelled = requested();

      output = 'Cancelled answer';
      duringCall = async () => {
        await cancel('cancelled');
      };
      await expect(execute(cancelled, 'cancelled')).rejects.toSatisfy(() => true);
      assert.notStrictEqual(versionOf(cancelled.versionId)?.status, 'complete');
      assert.ok(
        host.context.db.orm
          .select()
          .from(s.citations)
          .all()
          .find((c) => c.version_id === grounded.versionId)?.quote === 'alpha old evidence'
      );
      const attachmentAnswer = await notes.message(grounded.messageId);
      const attachmentEdit = await notes.editMessage({
        messageId: grounded.messageId,
        text: 'Edited attachment answer [1]'
      });

      assert.strictEqual(attachmentAnswer.citations[0]?.sourceId, source.id);
      expect(attachmentEdit.citations).toStrictEqual(attachmentAnswer.citations);
      const selected = await run(
        Effect.gen(function* () {
          const materials = yield* Pages;
          const notes = yield* Notes;
          const note = yield* notes.createNote({ title: 'Selected passages' });
          const block = paragraph('secret before alpha selected passage secret after alpha');
          const material = yield* materials.create({
            createKey: crypto.randomUUID(),
            inputs: [],
            citations: [],
            title: 'Exact authored input',
            noteId: note.id,
            document: document([block])
          });

          assert.ok(material.version);

          yield* notes.updateNoteSelection({
            noteId: note.id,
            expectedRevision: 0n,
            targets: [
              {
                input: { kind: 'page', versionId: material.version.id },
                scope: {
                  kind: 'ranges',
                  ranges: [
                    {
                      blockId: block.id,
                      start: 14,
                      end: 36
                    },
                    {
                      blockId: block.id,
                      start: 14,
                      end: 19
                    },
                    {
                      blockId: block.id,
                      start: 50,
                      end: 55
                    }
                  ]
                }
              }
            ]
          });
          const message = yield* notes.postMessage({
            noteId: note.id,
            text: 'Explain alpha'
          });
          const request = yield* notes.requestReply({
            noteId: note.id,
            intentKey: 'exact-workflow'
          });

          yield* notes.updateNoteSelection({
            noteId: note.id,
            expectedRevision: 1n,
            targets: []
          });
          yield* notes.editMessage({
            messageId: message.id,
            text: 'New unrelated message'
          });

          return request;
        })
      );
      const selectedEvent = decodedEvents(host.context, 'NoteGenerationRequested').find(
        (event) => event.correlationId === selected.requestId
      )!;

      assertEventType({ assert }, selectedEvent, 'NoteGenerationRequested', 'wrong selected event');
      toolCall = true;
      output = 'Exact answer [1]';
      await execute(selectedEvent, 'selected-range');
      expect(bodies.at(-1)!).toMatch(/alpha selected passage/);
      expect(bodies.at(-1)!).toMatch(/secret before.*secret after/);
      expect(bodies.at(-1)!).not.toMatch(/New unrelated message/);
      const selectedAnswer = await notes.message(selected.messageId);

      assert.ok(
        selectedAnswer.citations[0]?.quote ===
          'secret before alpha selected passage secret after alpha'
      );
      assert.strictEqual(selectedAnswer.citations[0]?.rangeStart, 0);
      expect(
        selectedAnswer.citations.map((citation) => [citation.rangeStart, citation.rangeEnd])
      ).toStrictEqual([[0, 55]]);
      await execute(selectedEvent, 'selected-range');
      const selectedEdit = await notes.editMessage({
        messageId: selected.messageId,
        text: 'Retained evidence [1]'
      });

      expect(selectedEdit.citations).toStrictEqual(selectedAnswer.citations);
      await assertLongHistoryPreservesEarlyMessages({ assert });

      const marked = await run(
        Effect.gen(function* () {
          const c = yield* Notes;
          const notebook = yield* c.createNote({ title: 'Question and answer' });
          const note = yield* c.postMessage({
            noteId: notebook.id,
            text: 'Why does ice float?',
            requestReply: false
          });

          return yield* c.setMessageKind({
            messageId: note.id,
            expectedActiveVersionId: note.activeVersionId!,
            kind: 'question'
          });
        })
      );
      const questionEvent = decodedEvents(host.context).find(
        (event) =>
          event.type === 'NoteGenerationRequested' &&
          event.requestId === marked.question?.answerRequestId
      );

      assertEventType(
        { assert },
        questionEvent,
        'NoteGenerationRequested',
        'missing in-place answer event'
      );
      output = 'Ice is less dense than water.';
      const callsBeforeQuestion = calls;

      await execute(questionEvent, 'answer-question-in-place');
      await execute(questionEvent, 'answer-question-in-place');
      expect(calls).toBe(callsBeforeQuestion + 1);
      const answeredQuestion = await notes.message(marked.id);

      expect(answeredQuestion.activeVersionId).toBe(questionEvent.versionId);
      expect(answeredQuestion.versions).toHaveLength(2);
      expect(latestVersion({ assert }, answeredQuestion.versions).text).toBe(
        '**Question**\n\nWhy does ice float?\n\n**Answer**\n\nIce is less dense than water.'
      );

      async function assertLongHistoryPreservesEarlyMessages({
        assert: assertions
      }: Pick<test.server.Context, 'assert'>) {
        const assert: test.Assert = assertions;

        const longNote = await notes.createNote({ project: project.id, title: 'Long' });
        const early = await notes.postMessage({ noteId: longNote.id, text: 'Early message' });

        for (let i = 0; i < 55; i++) {
          await notes.postMessage({ noteId: longNote.id, text: `Later ${i}` });
        }

        const earlyRewrite = await notes.rewriteMessage({ messageId: early.id, origin: 'improve' });
        const earlySnapshot = await notes.replySnapshot({ requestId: earlyRewrite.requestId });

        assert.ok(earlySnapshot.messages.at(-1)?.text === 'Early message');
      }
    });
  }
);

function assertEventType<T extends WorkflowEvent['type']>(
  { assert: assertions }: Pick<test.server.Context, 'assert'>,
  event: WorkflowEvent | undefined,
  type: T,
  message: string
): asserts event is Extract<WorkflowEvent, { type: T }> {
  const assert: test.Assert = assertions;

  assert.ok(event && event.type === type, message);
}

function latestVersion(
  { assert: assertions }: Pick<test.server.Context, 'assert'>,
  versions: readonly (typeof messageVersionSchema.Type)[]
) {
  const assert: test.Assert = assertions;

  const version = versions.at(-1);

  assert.ok(version, 'expected a retained message version');

  return version;
}
