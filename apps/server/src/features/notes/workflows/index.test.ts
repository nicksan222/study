/** @file Checks reply workflow checkpointing and rejects stale note context or citations absent from captured evidence. */

import { blockIdSchema, defaultWorkspacePreferences } from '@study/contracts';
import type { SourceId } from '@study/contracts';
import { sql } from '@study/db';
import * as s from '@study/db';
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
import { decodedEvents, findEvent, testAgents, testWorkflowEngine } from '#testing/workflow-engine';

import { noteReplyHandler, noteReplyWorkflow } from './index.ts';

test.server.stable(
  'reply checkpoints plain output and fences stale context and fabricated citations',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    let calls = 0;
    let output = 'A plain answer';
    let toolCall = false;
    const bodies: string[] = [];
    const lastBody = () => bodies.at(-1)!;
    /** One-shot actions run inside the next model resolution, language resolution, tool or text call. */
    const during: Partial<Record<'model' | 'language' | 'tool' | 'call', () => Promise<unknown>>> =
      {};
    /** Runs and clears the `hook` action, then yields `value`. */
    const fire = async <T>(hook: keyof typeof during, value?: T) => {
      const action = during[hook];

      delete during[hook];
      await action?.();

      return value as T;
    };
    const respond = async (_: Request, body: string) => {
      bodies.push(body);
      calls++;

      if (toolCall) {
        toolCall = false;
        await fire('tool');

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

      await fire('call');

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
              testAgents({
                model: () => Effect.promise(() => fire('model', model)),
                language: Effect.promise(() => fire('language', 'en' as const))
              })
            )
          ),
          Layer.provideMerge(testWorkflowEngine)
        )
      );
      const { run } = host;
      let notes = await host.use(Notes);
      const reopen = async () => {
        await host.reopen();
        notes = await host.use(Notes);
      };
      const requested = () => {
        const event = decodedEvents(host.context).at(-1);

        assert.ok(event?.type === 'NoteGenerationRequested', 'wrong event');

        return event;
      };

      type Requested = ReturnType<typeof requested>;

      const versionOf = (id: Requested['versionId']) =>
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
      /** Posts `text` to `noteId` and requests its reply. */
      const ask = async (noteId: typeof note.id, text: string, sourceIds?: SourceId[]) => {
        await notes.postMessage({ noteId, text, sourceIds });
        await notes.requestReply({ noteId });

        return requested();
      };
      const execute = (event: Requested, id: string) =>
        run(executeAdmitted(noteReplyWorkflow, id, { event }));
      const rejects = (event: Requested, id: string) =>
        expect(execute(event, id)).rejects.toSatisfy(() => true);
      /** Executes `event`, then again after reopening, and checks the replay reuses its checkpoint. */
      const executeAndReplay = async (event: Requested, id: string, providerCalls = 1) => {
        const before = calls;

        await execute(event, id);
        assert.strictEqual(calls, before + providerCalls);
        await reopen();
        await execute(event, id);
        assert.strictEqual(calls, before + providerCalls, `${id} must replay its checkpoint`);
      };
      const deleteDuring = (hook: keyof typeof during, event: Requested) => {
        during[hook] = () => notes.deleteMessage(event.messageId);
      };

      await run(
        Effect.flatMap(Settings, (settings) =>
          settings.saveWorkspacePreferences({
            ...defaultWorkspacePreferences,
            defaultAiDetail: 'detailed'
          })
        )
      );
      const first = await post();

      for (const [hook, id] of [
        [undefined, 'stale'],
        ['model', 'model-resolution-race'],
        ['language', 'language-resolution-race']
      ] as const) {
        const stale = await request();

        if (hook) deleteDuring(hook, stale);
        else await notes.deleteMessage(stale.messageId);

        await rejects(stale, id);
        assert.strictEqual(calls, 0, `${id}: stale context must not reach the provider`);
      }

      const current = await request('brief');

      await rejects({ ...current, messageId: first.id }, 'wrong-target');
      await notes.replySnapshot({ requestId: current.requestId });
      await executeAndReplay(current, 'replay');
      expect(bodies[0]!).toMatch(/detail.*brief/);
      assert.ok(versionOf(current.versionId)?.text === 'A plain answer');
      const reanswer = await notes.reanswer({ messageId: current.messageId });

      output = 'Another answer';
      await execute(requested(), 'reanswer');
      const answered = await notes.message(current.messageId);

      assert.strictEqual(reanswer.messageId, current.messageId);
      assert.strictEqual(answered.versions.length, 2);
      assert.ok(answered.versions.at(-1)!.text === 'Another answer');
      const rewrite = await notes.rewriteMessage({
        messageId: current.messageId,
        origin: 'instruction',
        instruction: 'Use bullet points'
      });

      output = 'Rewritten answer';
      await executeAndReplay(requested(), 'rewrite');
      const rewritten = (await notes.message(current.messageId)).versions.at(-1)!;

      assert.strictEqual(rewrite.messageId, current.messageId);
      assert.ok(rewritten.origin === 'instruction');
      assert.ok(rewritten.instruction === 'Use bullet points');
      expect(lastBody()).toMatch(/Another answer/);
      assert.strictEqual(lastBody().match(/Use bullet points/g)?.length, 1);
      expect(lastBody()).not.toMatch(/Preferences: \{\}/);
      expect(lastBody()).toMatch(/detail.*detailed/);
      const userRewrite = await notes.rewriteMessage({ messageId: first.id, origin: 'summarize' });

      output = 'Short question';
      await execute(requested(), 'rewrite-user');
      expect(lastBody()).not.toMatch(/Preferences: \{\}/);
      const userResult = await notes.message(first.id);

      assert.ok(userResult.versions.at(-1)!.origin === 'summarize');
      assert.strictEqual(userResult.activeVersionId, userRewrite.versionId);
      const superseded = await notes.rewriteMessage({
        messageId: current.messageId,
        origin: 'improve'
      });
      const supersededEvent = requested();
      const newer = await notes.rewriteMessage({
        messageId: current.messageId,
        origin: 'improve',
        instruction: 'Be clear'
      });
      const newerEvent = requested();
      const callsBeforeSuperseded = calls;

      assert.notStrictEqual(superseded.versionId, newer.versionId);
      await rejects(supersededEvent, 'superseded');
      await notes.editMessage({ messageId: current.messageId, text: 'Manual edit' });
      await rejects(newerEvent, 'manual-edit');
      assert.strictEqual(calls, callsBeforeSuperseded);
      output = 'A plain answer';
      await post();
      const racing = await request();

      deleteDuring('call', racing);
      await rejects(racing, 'race');
      output = 'Fake [1]';
      const fake = await request();

      await rejects(fake, 'fake');
      expect(lastBody()).toMatch(/Manual edit/);
      expect(lastBody()).toMatch(/"role":"assistant"/);
      expect(lastBody()).toMatch(/"role":"user"/);
      assert.strictEqual(versionOf(fake.versionId)?.status, undefined);
      assert.notStrictEqual((await request()).requestId, fake.requestId);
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
      const grounded = await ask(groundedNote.id, 'Find alpha', [source.id]);
      const replacement = evidence('alpha new evidence', 2);

      host.context.db.orm.run(
        sql`UPDATE source_processing SET document_id = ${replacement.id} WHERE source_id = ${source.id}`
      );
      toolCall = true;
      output = 'Grounded [1]';
      await execute(grounded, 'grounded');
      expect(lastBody()).toMatch(/alpha old evidence/);
      expect(lastBody()).not.toMatch(/alpha new evidence/);

      const toolRace = await ask(groundedNote.id, 'One more alpha question');
      const callsBeforeToolRace = calls;

      toolCall = true;
      deleteDuring('tool', toolRace);
      await rejects(toolRace, 'tool-step-race');
      assert.strictEqual(
        calls,
        callsBeforeToolRace + 1,
        'a stale tool round trip must not start another provider call'
      );

      const cancelled = await ask(groundedNote.id, 'Cancel this');

      output = 'Cancelled answer';
      during.call = () =>
        run(
          WorkflowEngine.WorkflowEngine.use((engine) =>
            engine.interruptUnsafe(noteReplyWorkflow, 'cancelled')
          )
        );
      await rejects(cancelled, 'cancelled');
      assert.notStrictEqual(versionOf(cancelled.versionId)?.status, 'complete');
      const attachmentAnswer = await notes.message(grounded.messageId);
      const attachmentEdit = await notes.editMessage({
        messageId: grounded.messageId,
        text: 'Edited attachment answer [1]'
      });

      expect(attachmentAnswer.citations[0]).toMatchObject({
        sourceId: source.id,
        quote: 'alpha old evidence'
      });
      expect(attachmentEdit.citations).toStrictEqual(attachmentAnswer.citations);
      const pages = await host.use(Pages);
      const selectedNote = await notes.createNote({ title: 'Selected passages' });
      const block = paragraph('secret before alpha selected passage secret after alpha');
      const material = await pages.create({
        createKey: crypto.randomUUID(),
        inputs: [],
        citations: [],
        title: 'Exact authored input',
        noteId: selectedNote.id,
        document: document([block])
      });

      assert.ok(material.version);
      await notes.updateNoteSelection({
        noteId: selectedNote.id,
        expectedRevision: 0n,
        targets: [
          {
            input: { kind: 'page', versionId: material.version.id },
            scope: {
              kind: 'ranges',
              ranges: (
                [
                  [14, 36],
                  [14, 19],
                  [50, 55]
                ] as const
              ).map(([start, end]) => ({ blockId: block.id, start, end }))
            }
          }
        ]
      });
      const question = await notes.postMessage({ noteId: selectedNote.id, text: 'Explain alpha' });
      const selected = await notes.requestReply({
        noteId: selectedNote.id,
        intentKey: 'exact-workflow'
      });

      await notes.updateNoteSelection({
        noteId: selectedNote.id,
        expectedRevision: 1n,
        targets: []
      });
      await notes.editMessage({ messageId: question.id, text: 'New unrelated message' });
      const selectedEvent = findEvent(
        assert,
        host.context,
        'NoteGenerationRequested',
        (event) => event.correlationId === selected.requestId
      );

      toolCall = true;
      output = 'Exact answer [1]';
      await executeAndReplay(selectedEvent, 'selected-range', 2);
      expect(lastBody()).toMatch(/alpha selected passage/);
      expect(lastBody()).toMatch(/secret before.*secret after/);
      expect(lastBody()).not.toMatch(/New unrelated message/);
      const selectedAnswer = await notes.message(selected.messageId);

      expect(
        selectedAnswer.citations.map(({ quote, rangeStart, rangeEnd }) => [
          quote,
          rangeStart,
          rangeEnd
        ])
      ).toStrictEqual([['secret before alpha selected passage secret after alpha', 0, 55]]);
      const selectedEdit = await notes.editMessage({
        messageId: selected.messageId,
        text: 'Retained evidence [1]'
      });

      expect(selectedEdit.citations).toStrictEqual(selectedAnswer.citations);
      const longNote = await notes.createNote({ project: project.id, title: 'Long' });
      const early = await notes.postMessage({ noteId: longNote.id, text: 'Early message' });

      for (let i = 0; i < 55; i++) {
        await notes.postMessage({ noteId: longNote.id, text: `Later ${i}` });
      }

      const earlyRewrite = await notes.rewriteMessage({ messageId: early.id, origin: 'improve' });
      const earlySnapshot = await notes.replySnapshot({ requestId: earlyRewrite.requestId });

      assert.ok(earlySnapshot.messages.at(-1)?.text === 'Early message');
      const questionNote = await notes.createNote({ title: 'Question and answer' });
      const asked = await notes.postMessage({
        noteId: questionNote.id,
        text: 'Why does ice float?',
        requestReply: false
      });
      const marked = await notes.setMessageKind({
        messageId: asked.id,
        expectedActiveVersionId: asked.activeVersionId!,
        kind: 'question'
      });
      const questionEvent = findEvent(
        assert,
        host.context,
        'NoteGenerationRequested',
        (event) => event.requestId === marked.question?.answerRequestId
      );

      output = 'Ice is less dense than water.';
      await executeAndReplay(questionEvent, 'answer-question-in-place');
      const answeredQuestion = await notes.message(marked.id);

      expect(answeredQuestion.activeVersionId).toBe(questionEvent.versionId);
      expect(answeredQuestion.versions).toHaveLength(2);
      expect(answeredQuestion.versions.at(-1)!.text).toBe(
        '**Question**\n\nWhy does ice float?\n\n**Answer**\n\nIce is less dense than water.'
      );
    });
  }
);
