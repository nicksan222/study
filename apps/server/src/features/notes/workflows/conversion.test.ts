import { sourceProcessingRequestedSchema, noteGenerationRequestedSchema } from '@study/contracts';
import { defaultAgentRules } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import { workflowEvents } from '@study/db';
import {
  agentsLayer,
  Database,
  normalizeError,
  WorkflowConfiguration,
  decodeEvent
} from '@study/server';
import type { AgentsConfig } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { Notes } from '#server/features/notes/index';
import { Settings } from '#server/features/settings/index';
import { textConversionAgent } from '#server/features/sources/agents/text-conversion';
import { Sources } from '#server/features/sources/index';
import { chatGptPeer, eventsResponse } from '#server/platform/ai/test-support';
import { withTestPublication } from '#testing/publication';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Tests durable text conversion and exact PDF attachment extraction reuse.           │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks model routing and checkpointed conversion publication.                          │
 * │ - Preserves attachment bytes and excludes unrelated note messages.                       │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Tests use real SQLite and workflow services with a controlled model transport.           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { textResponseEvents } from '#testing/responses';
import { withTestAdmission } from '#testing/workflow-admission';
import { testWorkflowEngine } from '#testing/workflow-engine';

import { noteReplyHandler, noteReplyWorkflow } from './index.ts';

type GenerationEvent = Extract<ReturnType<typeof decodeEvent>, { type: 'NoteGenerationRequested' }>;

/** Notes, sources and settings with the reply workflow answering on the small tier. */
const conversionHost = (
  { feature, expect }: Pick<test.server.Context, 'feature' | 'expect'>,
  model: AgentsConfig['model']
) =>
  feature(
    noteReplyWorkflow.toLayer(noteReplyHandler).pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          Notes.layer,
          Sources.layer,
          Settings.layer,
          Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('test') }),
          agentsLayer({
            language: 'english',
            rules: Effect.succeed(defaultAgentRules),
            searchSources: () => Effect.succeed([]),
            model: (tier, call) => {
              expect(tier).toBe('tiny');

              return model(tier, call);
            }
          })
        )
      ),
      Layer.provideMerge(testWorkflowEngine)
    )
  );

/** Every decoded workflow event, oldest first. */
const events = Database.use(({ store }) =>
  Effect.sync(() =>
    store.db.orm
      .select()
      .from(workflowEvents)
      .all()
      .map((row) => decodeEvent(row.payload))
  )
);

/** The first generation request with `fields`, other than `exceptEventId`, as the reply payload. */
const generation = (
  fields: Partial<Pick<GenerationEvent, 'requestId' | 'messageId'>>,
  exceptEventId?: string
) =>
  events.pipe(
    Effect.map((all) =>
      Schema.decodeUnknownSync(noteGenerationRequestedSchema)(
        all.find(
          (event) =>
            event.type === 'NoteGenerationRequested' &&
            event.eventId !== exceptEventId &&
            Object.entries(fields).every(
              ([key, value]) => event[key as keyof typeof fields] === value
            )
        )
      )
    )
  );

const reply = (id: string, event: Effect.Success<ReturnType<typeof generation>>) =>
  Database.use(({ store }) =>
    withTestAdmission(
      store,
      noteReplyWorkflow,
      id,
      { event },
      WorkflowEngine.WorkflowEngine.use((engine) =>
        engine.execute(noteReplyWorkflow, { executionId: id, payload: { event } })
      )
    )
  );

test.server.stable(
  'conversion executes on the small tier, captures only its target and checkpoints publication',
  async ({ feature, createAiMock, expect }) => {
    using mock = createAiMock();
    const { context, run } = await conversionHost({ feature, expect }, (tier, call) =>
      mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError))
    );
    const conversion = mock.next(textConversionAgent, {
      input: { text: 'A complete\nparagraph.' },
      output: 'A complete paragraph.'
    });

    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const c = yield* Notes;
          const note = yield* c.createNote({ title: 'Conversion workflow' });
          const earlier = yield* c.postMessage({
            noteId: note.id,
            text: 'Unrelated earlier message',
            requestReply: false
          });

          yield* c.rewriteMessage({ messageId: earlier.id, origin: 'improve' });
          const noteMessage = yield* c.postMessage({
            noteId: note.id,
            text: 'A complete\nparagraph.',
            requestReply: false
          });
          const input = {
            messageId: noteMessage.id,
            expectedActiveVersionId: noteMessage.activeVersionId!,
            strategyId: 'chatgpt'
          };
          const receipt = yield* c.convertMessage(input);

          yield* c.convertMessage(input);
          const requested = (yield* events).filter(
            (event) =>
              event.type === 'NoteGenerationRequested' && event.requestId === receipt.requestId
          );

          expect(requested).toHaveLength(1);
          const event = Schema.decodeUnknownSync(noteGenerationRequestedSchema)(requested[0]);

          for (let attempt = 0; attempt < 2; attempt++) yield* reply('conversion-test', event);

          const completed = yield* c.message(noteMessage.id);

          expect(completed.activeVersionId).toBe(receipt.versionId);
          expect(completed.versions).toHaveLength(2);
          expect(completed.versions.at(-1)?.text).toBe('A complete paragraph.');
          expect((yield* Effect.promise(() => conversion.called)).input.text).toBe(
            'A complete\nparagraph.'
          );
          const sources = yield* Sources;
          const bytes = yield* Effect.promise(() =>
            Bun.file(
              new URL('../../sources/decoders/fixtures/two-pages.pdf', import.meta.url)
            ).bytes()
          );
          const source = yield* sources.createSource({
            name: 'two-pages.pdf',
            bytes,
            projectId: null
          });
          const sourceEvent = Schema.decodeUnknownSync(sourceProcessingRequestedSchema)(
            (yield* events).find(
              (event) => event.type === 'SourceProcessingRequested' && event.sourceId === source.id
            )
          );

          yield* withTestPublication(
            context,
            sources
              .publishSourceDocument({
                event: sourceEvent,
                document: {
                  blocks: [
                    plainBlock('heading', 'First page', { type: 'page', page: 1 }),
                    plainBlock('paragraph', 'Second page', { type: 'page', page: 2 })
                  ],
                  meta: {
                    extractor: 'vision',
                    extractorVersion: 1,
                    provider: 'chatgpt',
                    durationMs: null,
                    pageCount: 2,
                    refiners: [],
                    waitingFor: [],
                    corrected: false,
                    omissions: []
                  }
                }
              })
              .pipe(Effect.asVoid)
          );
          const attachment = yield* c.postMessage({
            noteId: note.id,
            text: '',
            sourceIds: [source.id],
            requestReply: false
          });
          const converted = yield* c.convertMessage({
            messageId: attachment.id,
            expectedActiveVersionId: attachment.activeVersionId!,
            strategyId: 'chatgpt'
          });

          yield* reply(
            'pdf-conversion-test',
            yield* generation({ requestId: converted.requestId })
          );
          const pdf = yield* c.message(attachment.id);

          expect(pdf.parts).toEqual(attachment.parts);
          expect(pdf.versions.at(-1)?.text).toBe('First page\n\nSecond page');
          mock.verify();
          expect(
            (yield* sources.exportRevision({ sourceId: source.id, revision: 1n })).bytes
          ).toEqual(bytes);
          const threaded = yield* c.postMessage({
            noteId: note.id,
            threadRoot: attachment.parts[0].id,
            text: '',
            sourceIds: [source.id],
            requestReply: false
          });
          const threadReceipt = yield* c.convertMessage({
            messageId: threaded.id,
            expectedActiveVersionId: threaded.activeVersionId!,
            strategyId: 'chatgpt'
          });

          yield* reply(
            'thread-pdf-conversion-test',
            yield* generation({ requestId: threadReceipt.requestId })
          );
          expect((yield* c.message(threaded.id)).versions.at(-1)?.text).toBe(
            'First page\n\nSecond page'
          );
        })
      )
    );
  }
);

test.server.stable(
  'exhausted automatic conversions unblock replies and retry their captured input',
  async ({ feature, expect }) => {
    let calls = 0;
    let available = false;

    await chatGptPeer(
      () => {
        calls++;

        return available
          ? eventsResponse(textResponseEvents('Saved text.'))
          : new Response('Unavailable', { status: 503 });
      },
      async (model) => {
        const { run } = await conversionHost({ feature, expect }, () => Effect.succeed(model));

        await run(
          Effect.gen(function* () {
            const c = yield* Notes;
            const settings = yield* Settings;

            yield* settings.saveWorkspacePreferences({
              ...(yield* settings.workspacePreferences()),
              textConversionMode: 'automatic'
            });
            const note = yield* c.createNote({ title: 'Failed automatic conversion' });
            const noteMessage = yield* c.postMessage({
              noteId: note.id,
              text: 'Saved\ntext.',
              requestReply: false
            });
            const event = yield* generation({ messageId: noteMessage.id });
            const result = yield* Effect.result(reply('failed-conversion-test', event));

            expect(result._tag).toBe('Failure');
            expect(calls).toBe(4);
            const failed = yield* c.message(noteMessage.id);

            expect(failed.activeVersionId).toBe(noteMessage.activeVersionId);
            expect(failed.versions.at(-1)?.status).toBe('failed');
            expect(
              (yield* c.inspectReplySnapshot({ requestId: event.requestId })).messages[0].text
            ).toBe('Saved\ntext.');
            expect((yield* c.requestReply({ noteId: note.id })).requestId).toBeTruthy();
            available = true;
            const retry = yield* c.convertMessage({
              messageId: noteMessage.id,
              expectedActiveVersionId: noteMessage.activeVersionId!,
              strategyId: 'chatgpt'
            });

            yield* reply(
              'retried-conversion-test',
              yield* generation({ requestId: retry.requestId }, event.eventId)
            );
            expect(calls).toBe(5);
            expect((yield* c.message(noteMessage.id)).versions.at(-1)).toMatchObject({
              id: event.versionId,
              status: 'complete',
              text: 'Saved text.'
            });
          })
        );
      }
    );
  }
);
