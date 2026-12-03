import { test } from '@study/testing';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies notebook tools reuse named notes and protect Assistant notes.             │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Tests exact-name reuse, pagination, subject memberships and history through services.  │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real feature services.                                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { Effect } from 'effect';

import { Notes } from '#server/features/notes/index';
import { toolEnvironment } from '#testing/agent-environment';

import { noteTools } from './notes.ts';
import { subjectTools } from './subjects.ts';

test.server.stable(
  'notebook tools scope exact-name retries, page history and preserve memberships',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const { run } = await feature(Notes.layer);

    await run(
      Effect.gen(function* () {
        const subject = yield* subjectTools.create_subject.execute(
          { name: 'Biology' },
          toolEnvironment
        );
        const first = yield* noteTools.create_note.execute(
          { title: ' Revision ' },
          toolEnvironment
        );
        const service = yield* Notes;

        // The reusable note must be found beyond the first page.
        for (let i = 0; i < 100; i++) yield* service.createNote({ title: `Other ${i}` });

        const retry = yield* noteTools.create_note.execute({ title: 'Revision' }, toolEnvironment);

        expect(retry.id).toBe(first.id);
        const scoped = yield* noteTools.create_note.execute(
          { title: 'Revision', project: subject.id },
          toolEnvironment
        );

        expect(scoped.id).not.toBe(first.id);
        expect(
          (yield* noteTools.create_note.execute(
            { title: 'Revision', project: subject.id },
            toolEnvironment
          )).id
        ).toBe(scoped.id);
        yield* noteTools.link_note_subject.execute(
          { noteId: first.id, projectId: subject.id },
          toolEnvironment
        );
        yield* noteTools.link_note_subject.execute(
          { noteId: first.id, projectId: subject.id },
          toolEnvironment
        );
        expect(
          (yield* noteTools.read_note.execute({ id: first.id }, toolEnvironment)).projectIds
        ).toStrictEqual([subject.id]);
        yield* noteTools.unlink_note_subject.execute(
          { noteId: first.id, projectId: subject.id },
          toolEnvironment
        );
        expect(
          (yield* noteTools.read_note.execute({ id: first.id }, toolEnvironment)).projectIds
        ).toStrictEqual([]);
        yield* service.postMessage({ noteId: first.id, text: 'First note' });
        yield* service.postMessage({ noteId: first.id, text: 'Second note' });
        const page = yield* noteTools.read_note_history.execute(
          { noteId: first.id, limit: 1 },
          toolEnvironment
        );

        assert.ok(page.next);
        const older = yield* noteTools.read_note_history.execute(
          { noteId: first.id, limit: 1, before: page.next },
          toolEnvironment
        );

        expect(older.items).toHaveLength(1);
        expect(older.items[0].id).not.toBe(page.items[0].id);
        expect(older.next).toBeNull();
        expect(
          (yield* noteTools.rename_note.execute(
            { id: first.id, title: 'Exam review' },
            toolEnvironment
          )).title
        ).toBe('Exam review');
        const assistant = yield* service.assistantNote();

        for (const operation of [
          noteTools.read_note.execute({ id: assistant.id }, toolEnvironment).pipe(Effect.asVoid),
          noteTools.rename_note
            .execute({ id: assistant.id, title: 'Wrong' }, toolEnvironment)
            .pipe(Effect.asVoid),
          noteTools.read_note_history
            .execute({ noteId: assistant.id, limit: 10 }, toolEnvironment)
            .pipe(Effect.asVoid),
          noteTools.link_note_subject
            .execute({ noteId: assistant.id, projectId: subject.id }, toolEnvironment)
            .pipe(Effect.asVoid)
        ])
          expect((yield* Effect.flip(operation)).kind).toBe('not_found');
      })
    );
  }
);
