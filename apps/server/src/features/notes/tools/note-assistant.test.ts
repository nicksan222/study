import { createBlock } from '@study/contracts';
import { useStore, transaction } from '@study/server';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies note tool isolation and versioned edits against real SQLite.              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises forbidden reads, edits, detached content and deletion ownership.             │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Tests use production feature services with temporary databases and no external model     │
 * │ requests.                                                                                │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect, Layer, Option } from 'effect';

import { Notes } from '#server/features/notes/index';
import { NoteDeletionCorrelationStore } from '#server/features/notes/store/deletion';
import { Pages } from '#server/features/pages/index';
import { Sources } from '#server/features/sources/index';

import { noteAssistantTools } from './note-assistant.ts';

const environment = { language: 'en', searchSources: () => Effect.succeed([]) };

const body = (text: string) => ({
  blocks: [
    createBlock(
      { type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] },
      { type: 'authored' }
    )
  ],
  meta: {
    extractor: null,
    extractorVersion: 0,
    provider: null,
    durationMs: null,
    pageCount: null,
    refiners: [],
    waitingFor: [],
    corrected: false,
    omissions: []
  }
});

test.server.stable(
  'note tools enforce scope for every note, document and source and preserve edit versions',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const { run } = await feature(
      Notes.layer.pipe(Layer.provideMerge(Layer.merge(Pages.layer, Sources.layer)))
    );

    await run(
      Effect.gen(function* () {
        const c = yield* Notes;
        const docs = yield* Pages;
        const sources = yield* Sources;
        const a = yield* c.createNote({ title: 'Visible notebook' });
        const b = yield* c.createNote({ title: 'PRIVATE OTHER NOTEBOOK' });
        const note = yield* c.postMessage({ noteId: a.id, text: 'Original note' });
        const otherNote = yield* c.postMessage({ noteId: b.id, text: 'PRIVATE OTHER NOTE' });
        const document = yield* docs.create({
          createKey: 'visible',
          title: 'Visible document',
          document: body('Original body'),
          inputs: [],
          citations: [],
          noteId: a.id
        });
        const otherPage = yield* docs.create({
          createKey: 'other',
          title: 'PRIVATE OTHER DOCUMENT',
          document: body('PRIVATE BODY'),
          inputs: [],
          citations: [],
          noteId: b.id
        });
        const source = yield* sources.createSource({
          name: 'private.txt',
          bytes: new TextEncoder().encode('PRIVATE SOURCE'),
          projectId: null
        });

        yield* transaction((tx) =>
          Sources.attachInTransaction(tx, { noteId: b.id, sourceId: source.id })
        );
        const tools = noteAssistantTools(a.id);
        const initial = yield* tools.read_note_context.execute({}, environment);

        expect(initial.notes.items.map((item) => item.id)).toEqual([note.id]);
        expect(initial.pages.items.map((item) => item.id)).toEqual([document.id]);
        expect(initial.sources).toEqual([]);
        expect(Object.keys(tools)).not.toContain('read_settings');
        expect(Object.keys(tools)).not.toContain('list_notes');
        expect(Object.keys(tools)).not.toContain('link_page_note');
        expect(
          (yield* Effect.flip(
            tools.edit_note_message.execute(
              {
                messageId: otherNote.id,
                expectedActiveVersionId: otherNote.activeVersionId!,
                text: 'Wrong'
              },
              environment
            )
          )).kind
        ).toBe('not_found');
        expect(
          (yield* Effect.flip(tools.read_page.execute({ id: otherPage.id }, environment))).kind
        ).toBe('not_found');
        assert.ok(otherPage.headVersionId);
        expect(
          (yield* Effect.flip(
            tools.save_page.execute(
              {
                pageId: otherPage.id,
                expectedVersionId: otherPage.headVersionId,
                key: 'forbidden',
                document: body('Wrong')
              },
              environment
            )
          )).kind
        ).toBe('not_found');
        expect(
          (yield* Effect.flip(tools.read_note_source.execute({ id: source.id }, environment))).kind
        ).toBe('not_found');
        const edited = yield* tools.edit_note_message.execute(
          {
            messageId: note.id,
            expectedActiveVersionId: note.activeVersionId!,
            text: 'Improved note'
          },
          environment
        );

        expect(edited.versions.some((version) => version.text === 'Original note')).toBe(true);
        expect(edited.versions.find((version) => version.id === edited.activeVersionId)?.text).toBe(
          'Improved note'
        );
        expect(
          (yield* Effect.result(
            tools.edit_note_message.execute(
              {
                messageId: note.id,
                expectedActiveVersionId: note.activeVersionId!,
                text: 'Stale overwrite'
              },
              environment
            )
          ))._tag
        ).toBe('Failure');
        assert.ok(document.headVersionId);
        const saved = yield* tools.save_page.execute(
          {
            pageId: document.id,
            expectedVersionId: document.headVersionId,
            key: 'improve',
            document: body('Improved body')
          },
          environment
        );

        expect(saved.outcome).toBe('saved');
        expect((yield* docs.page({ id: otherPage.id })).version?.document).toEqual(
          otherPage.version!.document
        );
        yield* transaction((tx) =>
          Sources.attachInTransaction(tx, { noteId: a.id, sourceId: source.id })
        );
        expect(yield* tools.read_note_source.execute({ id: source.id }, environment)).toBeNull();
        yield* transaction((tx) =>
          Sources.archiveNoteInTransaction(tx, {
            noteId: a.id,
            sourceId: source.id,
            archivedAt: 1n
          })
        );
        expect(
          (yield* Effect.flip(tools.read_note_source.execute({ id: source.id }, environment))).kind
        ).toBe('not_found');
        yield* docs.detach({ pageId: document.id, noteId: a.id });
        expect(
          (yield* Effect.flip(
            tools.save_page.execute(
              {
                pageId: document.id,
                expectedVersionId: saved.currentVersionId,
                key: 'after-detach',
                document: body('Wrong')
              },
              environment
            )
          )).kind
        ).toBe('not_found');
      })
    );
  }
);

test.server.stable(
  'deleting a notebook retires scoped chat correlations before cascading its private messages',
  async ({ feature, expect }) => {
    const { run, use } = await feature(Notes.layer);
    const notes = await use(Notes);
    const parent = await notes.createNote({ title: 'Notebook' });
    const chat = await notes.noteAssistant({ noteId: parent.id });
    const reply = await notes.assistantAsk({
      noteId: chat.id,
      text: 'PRIVATE CHAT CONTENT',
      intentKey: 'scoped-delete'
    });
    const other = await notes.createNote({ title: 'Other' });
    const otherChat = await notes.noteAssistant({ noteId: other.id });

    await notes.deleteNote(parent.id);
    const correlations = await run(useStore(NoteDeletionCorrelationStore));

    expect((await run(correlations.deletionCorrelation(parent.id))).correlations).toContain(
      reply.requestId
    );
    expect(Option.isNone(await notes.findNote(chat.id))).toBe(true);
    expect(Option.isSome(await notes.findNote(otherChat.id))).toBe(true);
    await expect(notes.replySnapshot({ requestId: reply.requestId })).rejects.toMatchObject({
      kind: 'not_found'
    });
  }
);
