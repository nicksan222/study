import type { NoteId, PageVersionId, SourceId } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises exact note context capture through native RPC and migrated SQLite.       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks immutable historical inputs, bounded history and intent replay fences.          │
 * │ - Verifies selected image revisions and note-owned capture cleanup.                      │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses public feature services and real persistence without replacing workflow ownership.  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { pageVersionIdSchema } from '@study/contracts';
import { NotesRpc } from '@study/contracts';
import type { chatMessageSchema } from '@study/contracts';
import { createBlock } from '@study/contracts';
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Notes } from '#server/features/notes/index';
import { NotesRpcLive } from '#server/features/notes/rpc/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import { SourceStore } from '#server/features/sources/store/index';
import { testLiveQueries } from '#testing/live-queries';
import { withTestPublication } from '#testing/publication';

const content = (value: string) => ({
  blocks: [createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: value, marks: [] }] })],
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

/** Native notes RPC over the note, page, source and settings services it reads. */
const notesRpcHost = (feature: test.server.Context['feature']) =>
  feature(
    NotesRpcLive.pipe(
      Layer.provide(testLiveQueries),
      Layer.provideMerge(Layer.mergeAll(Notes.layer, Pages.layer, Sources.layer, Settings.layer))
    )
  );

test.server.stable(
  'native selection guards exact historic ranges, captures once and survives edits and reopen',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await notesRpcHost(feature);
    const captured = await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(NotesRpc, { flatten: true });
          const documents = yield* Pages;
          const first = yield* client('notes.createNote', { title: 'Quick' });
          const second = yield* client('notes.createNote', { title: 'Other' });
          const body = content('before 😀 selected after');
          const material = yield* documents.create({
            createKey: crypto.randomUUID(),
            inputs: [],
            citations: [],
            title: 'Shared',
            noteId: first.id,
            document: body
          });
          const documentId = material.version!.snapshotId;
          const range = {
            blockId: body.blocks[0]!.id,
            start: 10,
            end: 18
          };
          const target = {
            input: { kind: 'page' as const, versionId: material.version!.id },
            scope: { kind: 'ranges' as const, ranges: [range] }
          };

          yield* client('notes.updateNoteSelection', {
            noteId: first.id,
            expectedRevision: 0n,
            targets: [target]
          });
          assert.ok(
            (yield* Effect.flip(
              client('notes.updateNoteSelection', {
                noteId: first.id,
                expectedRevision: 0n,
                targets: []
              })
            )).kind === 'invalid_input'
          );
          expect(
            (yield* client('notes.noteSelection', { noteId: second.id })).targets
          ).toStrictEqual([]);
          const bad = {
            ...target,
            scope: { kind: 'ranges' as const, ranges: [{ ...range, start: 8 }] }
          };

          assert.ok(
            (yield* Effect.flip(
              client('notes.updateNoteSelection', {
                noteId: second.id,
                expectedRevision: 0n,
                targets: [bad]
              })
            )).kind === 'invalid_input'
          );
          assert.ok(
            (yield* Effect.flip(
              client('notes.updateNoteSelection', {
                noteId: second.id,
                expectedRevision: 0n,
                targets: [
                  {
                    ...target,
                    input: {
                      kind: 'page',
                      versionId: Schema.decodeUnknownSync(pageVersionIdSchema)(999n)
                    }
                  }
                ]
              })
            )).kind === 'not_found'
          );
          const intent = {
            noteId: first.id,
            intentKey: 'selection-only',
            instruction: 'Explain',
            preferences: { detail: 'brief' as const, language: 'english' as const }
          };
          const snapshot = yield* client('notes.captureNoteContext', intent);

          assert.ok(snapshot.inputs[0]!.excerpts[0]!.text === body.blocks[0]!.text);
          expect(snapshot.messages).toStrictEqual([]);
          yield* client('notes.updateNoteSelection', {
            noteId: first.id,
            expectedRevision: 1n,
            targets: []
          });
          expect(yield* client('notes.captureNoteContext', intent)).toStrictEqual(snapshot);
          expect(
            yield* client('notes.captureNoteContext', {
              preferences: { language: 'english', detail: 'brief' },
              instruction: intent.instruction,
              intentKey: intent.intentKey,
              noteId: intent.noteId,
              threadRoot: undefined,
              throughMessageId: undefined
            })
          ).toStrictEqual(snapshot);
          assert.ok(
            (yield* Effect.flip(
              client('notes.captureNoteContext', {
                ...intent,
                instruction: 'Changed'
              })
            )).kind === 'invalid_input'
          );
          assert.ok(
            (yield* Effect.flip(
              client('notes.captureNoteContext', {
                ...intent,
                preferences: { detail: 'detailed' }
              })
            )).kind === 'invalid_input'
          );
          yield* client('notes.updateNoteSelection', {
            noteId: first.id,
            expectedRevision: 2n,
            targets: [target]
          });
          const message = yield* client('notes.postMessage', {
            noteId: first.id,
            text: 'Question'
          });
          const request = yield* client('notes.requestReply', {
            noteId: first.id,
            intentKey: 'reply',
            instruction: 'Use selected passage'
          });
          const before = yield* client('notes.replySnapshot', {
            requestId: request.requestId
          });

          yield* documents.save({
            pageId: material.id,
            expectedVersionId: material.version!.id,
            key: crypto.randomUUID(),
            document: content('new content')
          });

          yield* client('notes.editMessage', {
            messageId: message.id,
            text: 'Changed later'
          });
          yield* client('notes.updateNoteSelection', {
            noteId: first.id,
            expectedRevision: 3n,
            targets: []
          });
          expect(
            yield* client('notes.replySnapshot', { requestId: request.requestId })
          ).toStrictEqual(before);
          expect(
            yield* client('notes.requestReply', {
              noteId: first.id,
              intentKey: 'reply',
              instruction: 'Use selected passage'
            })
          ).toStrictEqual(request);
          const notes = yield* Notes;

          assert.ok(
            (yield* Effect.flip(
              withTestPublication(
                host.context,
                notes
                  .publishReply({
                    requestId: request.requestId,
                    text: 'Outside [1]',
                    citations: [
                      {
                        marker: 1,
                        sourceId: null,
                        input: { kind: 'page' as const, versionId: material.version!.id },
                        selectedRange: {
                          blockId: range.blockId,
                          start: 0,
                          end: body.blocks[0]!.text.length
                        },
                        documentId,
                        blockOrdinal: 0,
                        quote: 'absent words'
                      }
                    ]
                  })
                  .pipe(Effect.asVoid)
              )
            )).kind === 'invalid_input'
          );
          const publication = {
            requestId: request.requestId,
            text: 'Inside [1] and [2]',
            citations: [
              {
                marker: 1,
                sourceId: null,
                input: { kind: 'page' as const, versionId: material.version!.id },
                selectedRange: {
                  blockId: range.blockId,
                  start: 0,
                  end: body.blocks[0]!.text.length
                },
                documentId,
                blockOrdinal: 0,
                quote: 'selected'
              },
              {
                marker: 2,
                sourceId: null,
                input: { kind: 'page' as const, versionId: material.version!.id },
                selectedRange: {
                  blockId: range.blockId,
                  start: 0,
                  end: body.blocks[0]!.text.length
                },
                documentId,
                blockOrdinal: 0,
                quote: 'selected'
              }
            ]
          };

          for (const selectedRange of [undefined, range, { ...range, start: range.start - 1 }])
            assert.ok(
              (yield* Effect.flip(
                withTestPublication(
                  host.context,
                  notes
                    .publishReply({
                      ...publication,
                      citations: publication.citations.map((citation) => ({
                        ...citation,
                        selectedRange
                      }))
                    })
                    .pipe(Effect.asVoid)
                )
              )).kind === 'invalid_input'
            );

          for (let replay = 0; replay < 2; replay++)
            yield* withTestPublication(
              host.context,
              notes.publishReply(publication).pipe(Effect.asVoid)
            );

          const answer = yield* client('notes.message', { id: request.messageId });

          expect(answer.citations[0]!.input).toStrictEqual({
            kind: 'page',
            versionId: material.version!.id
          });
          assert.strictEqual(answer.citations[0]!.rangeStart, 0);
          assert.strictEqual(answer.citations[0]!.rangeEnd, body.blocks[0]!.text.length);
          assert.ok(answer.citations[0]!.origin === 'agent');
          assert.ok(answer.citations[0]!.precision === 'exact');
          const evidence = answer.citations[0]!.evidence;

          assert.ok(evidence?.availability === 'available');

          if (evidence?.availability === 'available') {
            assert.ok(evidence.precision === 'exact');
            assert.ok(evidence.excerpt === body.blocks[0]!.text);
            assert.strictEqual(evidence.snapshotId, documentId);
          }

          const thread = yield* client('notes.thread', {
            noteId: first.id,
            limit: 20
          });

          expect(thread.items.find((message) => message.id === answer.id)?.citations).toStrictEqual(
            answer.citations
          );
          const edited = yield* client('notes.editMessage', {
            messageId: request.messageId,
            text: 'Edited wording [2]'
          });

          expect(edited.citations).toStrictEqual([{ ...answer.citations[1]!, marker: 1 }]);
          assert.ok(edited.versions.at(-1)?.text === 'Edited wording [1]');
          expect(edited.citations[0]!.support).toStrictEqual({ state: 'unassessed' });
          assert.strictEqual(edited.citations[0]!.rangeStart, 0);
          assert.strictEqual(edited.citations[0]!.rangeEnd, body.blocks[0]!.text.length);
          yield* client('notes.setActiveVersion', {
            messageId: request.messageId,
            versionId: answer.activeVersionId!
          });
          expect(
            (yield* client('notes.message', { id: request.messageId })).citations
          ).toStrictEqual(answer.citations);
          yield* client('notes.deleteMessage', { id: request.messageId });
          assert.ok(
            (yield* Effect.flip(
              client('notes.requestReply', {
                noteId: first.id,
                intentKey: 'reply',
                instruction: 'Use selected passage'
              })
            )).kind === 'not_found'
          );
          const regenerated = yield* client('notes.requestReply', {
            noteId: first.id,
            intentKey: 'regenerated'
          });

          assert.notStrictEqual(regenerated.requestId, request.requestId);
          const regeneratedSnapshot = yield* client('notes.replySnapshot', {
            requestId: regenerated.requestId
          });

          assert.ok(regeneratedSnapshot.messages[0]!.text === 'Changed later');
          assert.strictEqual(
            regeneratedSnapshot.context!.inputs[0]!.excerpts[0]!.text,
            'new content'
          );

          return snapshot;
        })
      )
    );

    await host.reopen();
    expect(
      await (await host.use(Notes)).noteContext({ requestId: captured.requestId })
    ).toStrictEqual(captured);
  }
);

test.server.stable(
  'reply outbox rejection rolls back the logical context and retry uses original message versions',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(Notes.layer);
    const notes = await host.use(Notes);
    const { orm } = host.context.db;
    const note = await notes.createNote({ title: 'Rollback' });

    await notes.postMessage({ noteId: note.id, text: 'Original' });
    orm.run(
      sql`CREATE TRIGGER reject_context_event BEFORE INSERT ON workflow_events BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(notes.requestReply({ noteId: note.id, intentKey: 'retry' })).rejects.toBeDefined();
    assert.strictEqual(orm.select().from(s.note_run_contexts).all().length, 0);
    assert.strictEqual(orm.select().from(s.note_reply_requests).all().length, 0);
    orm.run(sql`DROP TRIGGER reject_context_event`);
    const request = await notes.requestReply({ noteId: note.id, intentKey: 'retry' });

    assert.ok((await notes.noteContext(request)).messages[0]!.text === 'Original');
  }
);

test.server.stable(
  'active membership controls capture independently of selection and all notes are retained',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(Layer.mergeAll(Notes.layer, Pages.layer, Settings.layer));
    const notes = await host.use(Notes);
    const documents = await host.use(Pages);
    const invalid = { kind: 'invalid_input' };
    const page = (title: string, text: string, noteId?: NoteId) =>
      documents.create({
        createKey: crypto.randomUUID(),
        inputs: [],
        citations: [],
        title,
        noteId,
        document: content(text)
      });
    const capture = (intentKey: string) =>
      notes.captureNoteContext({ noteId: first.id, intentKey, instruction: '', preferences: {} });
    const first = await notes.createNote({ title: 'One' });
    const second = await notes.createNote({ title: 'Two' });

    await expect(capture('empty')).rejects.toMatchObject(invalid);
    const a = await page('A', 'Alpha', first.id);
    const b = await page('B', 'Beta');

    expect((await notes.noteSelection({ noteId: first.id })).targets).toStrictEqual([]);
    await documents.detach({ noteId: first.id, pageId: a.id });
    await documents.attach({ noteId: first.id, pageId: b.id });
    const targets = [a, b].map((item) => ({
      input: { kind: 'page' as const, versionId: item.version!.id },
      scope: { kind: 'document' as const }
    }));

    await notes.updateNoteSelection({ noteId: first.id, expectedRevision: 0n, targets });
    await notes.updateNoteSelection({
      noteId: second.id,
      expectedRevision: 0n,
      targets: [targets[0]!]
    });
    await notes.updateNoteSelection({
      noteId: first.id,
      expectedRevision: 1n,
      targets: targets.toReversed()
    });
    const ordered = await capture('ordered');

    expect(ordered.inputs.map((item) => item.input)).toStrictEqual([
      { kind: 'page', versionId: b.version!.id }
    ]);
    assert.strictEqual((await notes.noteSelection({ noteId: second.id })).targets.length, 1);
    const draftOwner = await page('Draft', 'Unpublished');
    const save = (text: string) =>
      documents.save({
        pageId: draftOwner.id,
        expectedVersionId: draftOwner.version!.id,
        key: crypto.randomUUID(),
        document: content(text)
      });

    await save('Published replacement');
    const draft = await save('Retained alternative');

    for (const rejected of [
      [
        {
          input: { kind: 'page' as const, versionId: draft.submittedVersionId },
          scope: { kind: 'document' as const }
        }
      ],
      [targets[0]!, targets[0]!]
    ])
      await expect(
        notes.updateNoteSelection({ noteId: second.id, expectedRevision: 1n, targets: rejected })
      ).rejects.toMatchObject(invalid);

    for (let i = 0; i < 55; i++)
      await notes.postMessage({ noteId: first.id, text: 'Message ' + i });

    const history = await capture('bounded');

    assert.throws(() =>
      host.context.db.orm
        .update(s.note_run_contexts)
        .set({ snapshot: '{}' })
        .where(eq(s.note_run_contexts.request_id, history.requestId))
        .run()
    );
    assert.strictEqual(history.messages.length, 55);
    assert.strictEqual(history.excludedMessages, 0);
    assert.ok(history.messages[0]!.text === 'Message 0');
    await notes.deleteMessage(history.messages[0]!.messageId);
    expect(await notes.inspectNoteContext({ requestId: history.requestId })).toStrictEqual(history);
    await expect(notes.noteContext({ requestId: history.requestId })).rejects.toMatchObject({
      kind: 'not_found'
    });
    await expect(capture('bounded')).rejects.toMatchObject({ kind: 'not_found' });
    assert.ok(
      (await notes.noteContext({ requestId: ordered.requestId })).inputs[0]!.excerpts[0]!.text ===
        'Beta'
    );
  }
);

test.server.stable(
  'active image documents retain whole bodies and exact asset revisions despite manual range selection',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await notesRpcHost(feature);
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

    const saved = await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(NotesRpc, { flatten: true });
          const documents = yield* Pages;
          const sources = yield* Sources;
          const note = yield* client('notes.createNote', {
            title: 'Selected image'
          });
          const image = yield* sources.createSource({
            projectId: null,
            name: 'figure.png',
            bytes
          });
          const block = createBlock({
            type: 'image',
            sourceId: image.id,
            revision: 1,
            alt: 'Selected figure caption'
          });
          const material = yield* documents.create({
            createKey: crypto.randomUUID(),
            inputs: [],
            citations: [],
            title: 'Illustrated document',
            noteId: note.id,

            document: {
              ...content('Hidden surrounding text'),
              blocks: [content('Hidden surrounding text').blocks[0]!, block]
            }
          });

          yield* client('notes.updateNoteSelection', {
            noteId: note.id,
            expectedRevision: 0n,
            targets: [
              {
                input: { kind: 'page', versionId: material.version!.id },
                scope: { kind: 'blocks', blockIds: [block.id] }
              }
            ]
          });
          const intent = {
            noteId: note.id,
            intentKey: 'image',
            instruction: 'Explain this figure',
            preferences: {}
          };
          const snapshot = yield* client('notes.captureNoteContext', intent);
          const input = snapshot.inputs[0]!;

          assert.ok(input.document);
          assert.strictEqual(input.excerpts.length, 2);
          assert.strictEqual(input.excerpts[1]!.blockOrdinal, 1);
          expect(input.excerpts[1]!.content).toStrictEqual(block.content);
          assert.ok(input.excerpts[1]!.text === 'Selected figure caption');
          yield* client('notes.updateNoteSelection', {
            noteId: note.id,
            expectedRevision: 1n,
            targets: [
              {
                input: { kind: 'page', versionId: material.version!.id },
                scope: {
                  kind: 'ranges',
                  ranges: [
                    {
                      blockId: block.id,
                      start: 0,
                      end: 8
                    }
                  ]
                }
              }
            ]
          });
          const range = yield* client('notes.captureNoteContext', {
            ...intent,
            intentKey: 'alt-text-only'
          });

          expect(range.inputs).toStrictEqual(snapshot.inputs);
          yield* sources.replaceSource({
            id: image.id,
            expectedRevision: 1,
            name: 'figure.png',
            bytes: new Uint8Array([...bytes, 0])
          });
          yield* documents.save({
            pageId: material.id,
            expectedVersionId: material.version!.id,
            key: crypto.randomUUID(),

            document: {
              ...content('New surrounding text'),
              blocks: [
                createBlock(
                  { type: 'image', sourceId: image.id, revision: 2, alt: 'Replacement caption' },
                  block.anchor,
                  block.id
                )
              ]
            }
          });

          expect(yield* client('notes.captureNoteContext', intent)).toStrictEqual(snapshot);
          expect(
            (yield* sources.sourceSnapshot({ id: image.id, revision: 1 })).bytes
          ).toStrictEqual(bytes);

          return { snapshot, range, material, note, image };
        })
      )
    );

    await host.reopen();
    const notes = await host.use(Notes);

    expect(await notes.noteContext({ requestId: saved.snapshot.requestId })).toStrictEqual(
      saved.snapshot
    );
    expect(await notes.noteContext({ requestId: saved.range.requestId })).toStrictEqual(
      saved.range
    );
    await notes.deleteNote(saved.note.id);
    await expect(
      notes.inspectNoteContext({ requestId: saved.snapshot.requestId })
    ).rejects.toMatchObject({ kind: 'not_found' });
    assert.strictEqual(
      (await (await host.use(Pages)).page({ id: saved.material.id })).id,
      saved.material.id
    );
    expect(
      (await (await host.use(Sources)).sourceSnapshot({ id: saved.image.id, revision: 1 })).bytes
    ).toStrictEqual(bytes);
  }
);

function assertRetainedCitationShapes(
  { assert: assertions, expect }: Pick<test.server.Context, 'assert' | 'expect'>,
  read: typeof chatMessageSchema.Type,
  anchor: Extract<(typeof chatMessageSchema.Type.citations)[number]['anchor'], { type: 'text' }>,
  versionId: PageVersionId,
  _latestVersionId: PageVersionId,
  draftVersionId: PageVersionId,
  sourceId: SourceId
) {
  const assert: test.Assert = assertions;

  const [incomplete, mismatch, unpublished, attachment] = read.citations;

  for (const citation of read.citations) {
    assert.ok(citation.precision === 'unavailable');
    expect(citation.evidence).toStrictEqual({
      availability: 'unavailable',
      precision: 'unavailable',
      reason: 'captured_input_unavailable'
    });
    expect(citation.anchor).toStrictEqual(anchor);
  }

  expect(incomplete!.input).toStrictEqual({ kind: 'page', versionId });
  assert.ok(incomplete!.documentId === null);
  expect(mismatch!.input).toStrictEqual({ kind: 'page', versionId });
  expect(unpublished!.input).toStrictEqual({ kind: 'page', versionId: draftVersionId });
  assert.strictEqual(attachment!.sourceId, sourceId);
  assert.ok(attachment!.quote === 'Retained attachment');
}

test.server.stable(
  'retained legacy and attachment citations keep bounded precision; wrong exact identities never use latest content',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const host = await notesRpcHost(feature);
    const { orm } = host.context.db;

    const retained = await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const rpc = yield* RpcTest.makeClient(NotesRpc, { flatten: true });
          const documents = yield* Pages;
          const note = yield* rpc('notes.createNote', { title: 'Historic shapes' });
          const body = content('Same words in distinct documents');
          const material = yield* documents.create({
            createKey: crypto.randomUUID(),
            inputs: [],
            citations: [],
            title: 'Published',
            document: body
          });
          const latestOutcome = yield* documents.save({
            pageId: material.id,
            expectedVersionId: material.version!.id,
            key: crypto.randomUUID(),
            document: content(body.blocks[0]!.text)
          });
          const draftOutcome = yield* documents.save({
            pageId: material.id,
            expectedVersionId: material.version!.id,
            key: crypto.randomUUID(),
            document: body
          });
          const documentId = material.version!.snapshotId;
          const latest = yield* documents.version({ id: latestOutcome.submittedVersionId });
          const draft = yield* documents.version({ id: draftOutcome.submittedVersionId });
          const latestDocumentId = latest.snapshotId;
          const source = yield* (yield* Sources).createSource({
            projectId: null,
            name: 'attachment.txt',
            bytes: new TextEncoder().encode('Retained attachment')
          });
          const message = yield* rpc('notes.postMessage', {
            noteId: note.id,
            text: 'Legacy [1], mismatch [2], unpublished [3], attachment [4]'
          });
          const anchor = {
            type: 'text' as const,
            lineStart: 4,
            lineEnd: 4,
            start: 100,
            end: 140
          };
          const base = {
            version_id: message.activeVersionId!,
            source_id: null,
            authored_version_id: material.version!.id,
            document_id: null,
            block_id: null,
            range_start: null,
            range_end: null,
            source_name: 'Retained original name',
            anchor: JSON.stringify(anchor),
            quote: 'Same words'
          };

          // Seed retained legacy shapes; keep all foreign keys and permanent retention guards enabled.
          orm
            .insert(s.citations)
            .values([
              { ...base, marker: 1n },
              {
                ...base,
                marker: 2n,
                document_id: latestDocumentId,
                block_id: body.blocks[0]!.id,
                range_start: 0n,
                range_end: 10n
              },
              {
                ...base,
                marker: 3n,
                authored_version_id: draft.id,
                document_id: documentId,
                block_id: body.blocks[0]!.id,
                range_start: 0n,
                range_end: 10n
              },
              {
                ...base,
                marker: 4n,
                authored_version_id: null,
                source_id: source.id,
                quote: 'Retained attachment'
              }
            ])
            .run();
          const rows = orm.select().from(s.citations).all();
          const read = yield* rpc('notes.message', { id: message.id });

          assertRetainedCitationShapes(
            { assert, expect },
            read,
            anchor,
            material.version!.id,
            latest.id,
            draft.id,
            source.id
          );

          expect(
            (yield* rpc('notes.thread', { noteId: note.id, limit: 10 })).items[0]!.citations
          ).toStrictEqual(read.citations);
          const edited = yield* rpc('notes.editMessage', {
            messageId: message.id,
            text: 'Reordered [4] [2] [1] [3]'
          });

          expect(edited.citations).toStrictEqual(read.citations);
          const exactVersion = yield* rpc('notes.messageVersionCitations', {
            noteId: note.id,
            messageId: message.id,
            versionId: message.activeVersionId!
          });

          expect(exactVersion.citations).toStrictEqual(read.citations);
          expect(
            (yield* rpc('notes.setActiveVersion', {
              messageId: message.id,
              versionId: message.activeVersionId!
            })).citations
          ).toStrictEqual(read.citations);
          expect(
            orm
              .select()
              .from(s.citations)
              .where(eq(s.citations.version_id, message.activeVersionId!))
              .all()
          ).toStrictEqual(rows);

          return {
            id: message.id,
            noteId: note.id,
            versionId: message.activeVersionId!,
            citations: read.citations
          };
        })
      )
    );

    await host.reopen();
    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const rpc = yield* RpcTest.makeClient(NotesRpc, { flatten: true });

          expect((yield* rpc('notes.message', { id: retained.id })).citations).toStrictEqual(
            retained.citations
          );
          expect(
            (yield* rpc('notes.messageVersionCitations', {
              noteId: retained.noteId,
              messageId: retained.id,
              versionId: retained.versionId
            })).citations
          ).toStrictEqual(retained.citations);
        })
      )
    );
  }
);

test.server.stable(
  'native capture rejects foreign or deleted boundaries and preserves exact bounded replay',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await notesRpcHost(feature);

    await host.run(
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(NotesRpc, { flatten: true });
        const sources = yield* Sources;
        const note = yield* client('notes.createNote', { title: 'Bounded' });
        const other = yield* client('notes.createNote', { title: 'Other' });
        const first = yield* client('notes.postMessage', {
          noteId: note.id,
          text: 'First'
        });
        const deleted = yield* client('notes.postMessage', {
          noteId: note.id,
          text: 'Deleted'
        });

        yield* client('notes.deleteMessage', { id: deleted.id });
        const foreign = yield* client('notes.postMessage', {
          noteId: other.id,
          text: 'Foreign'
        });
        const source = yield* sources.createSource({
          name: 'thread.txt',
          projectId: null,
          bytes: new TextEncoder().encode('Attachment')
        });
        const processing = yield* sources.sourceProcessing(source.id);

        yield* transaction((tx) =>
          tx.store(SourceStore).publishSourceDocument({
            id: source.id,
            expectedRevision: 1,
            requestId: processing.requestId!,
            document: content('Attachment')
          })
        );
        const root = yield* client('notes.postMessage', {
          noteId: note.id,
          text: 'Root',
          sourceIds: [source.id]
        });
        const siblingRoot = yield* client('notes.postMessage', {
          noteId: note.id,
          text: 'Sibling',
          sourceIds: [source.id]
        });
        const threadRoot = root.parts[0]!.id;
        const sibling = yield* client('notes.postMessage', {
          noteId: note.id,
          threadRoot: siblingRoot.parts[0]!.id,
          text: 'Sibling child'
        });
        const child = yield* client('notes.postMessage', {
          noteId: note.id,
          threadRoot,
          text: 'Child'
        });
        const intent = {
          noteId: note.id,
          intentKey: 'exact-boundary',
          throughMessageId: first.id,
          instruction: '',
          preferences: {}
        };

        for (const [index, scope] of [
          { throughMessageId: deleted.id },
          { throughMessageId: foreign.id },
          { throughMessageId: child.id },
          { threadRoot, throughMessageId: sibling.id },
          { threadRoot, throughMessageId: siblingRoot.id }
        ].entries()) {
          assert.ok(
            (yield* Effect.flip(
              client('notes.captureNoteContext', {
                ...intent,
                ...scope,
                intentKey: 'invalid-' + index
              })
            )).kind === 'invalid_input'
          );
        }

        assert.strictEqual(host.context.db.orm.select().from(s.note_run_contexts).all().length, 0);
        const captured = yield* client('notes.captureNoteContext', intent);

        expect(captured.messages.map((message) => message.messageId)).toStrictEqual([first.id]);
        const rootOnly = yield* client('notes.captureNoteContext', {
          ...intent,
          intentKey: 'root-only',
          threadRoot,
          throughMessageId: root.id
        });

        expect(rootOnly.messages.map((message) => message.messageId)).toStrictEqual([root.id]);
        const threaded = yield* client('notes.captureNoteContext', {
          ...intent,
          intentKey: 'threaded',
          threadRoot,
          throughMessageId: child.id
        });

        expect(threaded.messages.map((message) => message.messageId)).toStrictEqual([
          root.id,
          child.id
        ]);
        yield* client('notes.editMessage', {
          messageId: first.id,
          text: 'Changed afterwards'
        });
        yield* client('notes.postMessage', { noteId: note.id, text: 'Later' });
        expect(yield* client('notes.captureNoteContext', intent)).toStrictEqual(captured);

        for (let index = 0; index < 3; index++)
          yield* client('notes.postMessage', {
            noteId: note.id,
            threadRoot,
            text: String(index).repeat(80000)
          });

        assert.strictEqual(
          (yield* Effect.flip(
            client('notes.captureNoteContext', {
              noteId: note.id,
              threadRoot,
              intentKey: 'oversized-thread',
              instruction: '',
              preferences: {}
            })
          )).kind,
          'not_enough'
        );
      }).pipe(Effect.scoped)
    );
  }
);
