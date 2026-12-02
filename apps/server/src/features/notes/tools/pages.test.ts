/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies authored page tools retain retry receipts and conflict alternatives.      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises creation, edits, metadata, archives and memberships through public tools.    │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses real services with an isolated SQLite database.                                     │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';

import { toolEnvironment } from '#testing/agent-environment';
import { document, paragraph } from '#testing/page-document';

import { noteTools } from './notes.ts';
import { pageTools } from './pages.ts';
import { subjectTools } from './subjects.ts';

test.server.stable(
  'document tools retain retries and conflicts while updating metadata and links',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const { run } = await feature(Layer.empty);

    await run(
      Effect.gen(function* () {
        const creation = {
          createKey: 'tool-document',
          title: 'Original',
          document: document([paragraph('Original body')]),
          inputs: [],
          citations: []
        };
        const first = yield* pageTools.create_page.execute(creation, toolEnvironment);

        assert.ok(first.version);
        expect((yield* pageTools.create_page.execute(creation, toolEnvironment)).id).toBe(first.id);
        const edit = {
          pageId: first.id,
          expectedVersionId: first.version.id,
          key: 'edit-1',
          document: document([paragraph('Saved body')])
        };
        const saved = yield* pageTools.save_page.execute(edit, toolEnvironment);

        expect(saved.outcome).toBe('saved');
        expect((yield* pageTools.save_page.execute(edit, toolEnvironment)).replayed).toBe(true);
        const conflict = yield* pageTools.save_page.execute(
          { ...edit, key: 'edit-stale', document: document([paragraph('Conflict body')]) },
          toolEnvironment
        );

        expect(conflict.outcome).toBe('conflict');
        expect(
          (yield* pageTools.read_page_version.execute(
            { id: conflict.submittedVersionId },
            toolEnvironment
          )).document.blocks[0].text
        ).toBe('Conflict body');
        expect(
          (yield* pageTools.read_page.execute({ id: first.id }, toolEnvironment)).headVersionId
        ).toBe(saved.submittedVersionId);
        const updated = yield* pageTools.update_page_metadata.execute(
          {
            id: first.id,
            title: 'Revised',
            expectedTitle: first.title,
            description: 'Exam notes',
            expectedDescription: null
          },
          toolEnvironment
        );

        expect(updated.title).toBe('Revised');
        expect(
          (yield* Effect.flip(
            pageTools.update_page_metadata.execute(
              {
                id: first.id,
                title: 'Stale',
                expectedTitle: first.title,
                description: null,
                expectedDescription: null
              },
              toolEnvironment
            )
          )).kind
        ).toBe('invalid_input');
        const subject = yield* subjectTools.create_subject.execute(
          { name: 'Biology' },
          toolEnvironment
        );
        const note = yield* noteTools.create_note.execute({ title: 'Revision' }, toolEnvironment);

        yield* pageTools.link_page_subject.execute(
          { pageId: first.id, projectId: subject.id },
          toolEnvironment
        );
        yield* pageTools.link_page_note.execute(
          { pageId: first.id, noteId: note.id },
          toolEnvironment
        );
        expect(
          (yield* pageTools.list_pages.execute(
            { limit: 10, archived: false, projectId: subject.id, noteId: note.id },
            toolEnvironment
          )).items.map((item) => item.id)
        ).toStrictEqual([first.id]);
        yield* pageTools.unlink_page_subject.execute(
          { pageId: first.id, projectId: subject.id },
          toolEnvironment
        );
        yield* pageTools.unlink_page_note.execute(
          { pageId: first.id, noteId: note.id },
          toolEnvironment
        );
        yield* pageTools.archive_page.execute({ id: first.id, archived: true }, toolEnvironment);
        expect(
          (yield* pageTools.list_pages.execute({ limit: 10, archived: false }, toolEnvironment))
            .items
        ).toHaveLength(0);
        expect(
          (yield* pageTools.list_pages.execute({ limit: 10, archived: true }, toolEnvironment))
            .items
        ).toHaveLength(1);
        yield* pageTools.archive_page.execute({ id: first.id, archived: false }, toolEnvironment);
        const restored = yield* pageTools.restore_page_version.execute(
          {
            pageId: first.id,
            expectedVersionId: saved.submittedVersionId,
            restoreVersionId: first.version.id,
            key: 'restore'
          },
          toolEnvironment
        );

        expect(restored.outcome).toBe('saved');
        const history = yield* pageTools.list_page_versions.execute(
          { pageId: first.id, limit: 1 },
          toolEnvironment
        );

        assert.ok(history.nextCursor);
        const inputCodec = Schema.toCodecJson(pageTools.read_page.input);

        expect((yield* Schema.decodeUnknownEffect(inputCodec)({ id: String(first.id) })).id).toBe(
          first.id
        );
        const encoded = yield* Schema.encodeUnknownEffect(
          Schema.toCodecJson(pageTools.read_page.output)
        )(yield* pageTools.read_page.execute({ id: first.id }, toolEnvironment));

        expect(() => JSON.stringify(encoded)).not.toThrow();
      })
    );
  }
);
