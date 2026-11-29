/** @file Verifies that copying note recordings preserves sealed audio in SQLite. */

import type { RecordingId } from '@study/contracts';
import { eq, recording_chunks, recordings } from '@study/db';
import { Database, ServerContext, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Notes } from '#server/features/notes/index';

import { copyNotesInTransaction } from './copy-notes.ts';
import { Recordings } from './index.ts';

test.server.stable(
  'recording copies retain the audio and are sealed independently',
  async ({ assert: assertions, databases, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Layer.merge(Notes.layer, Recordings.layer).pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );
    const chunks = (id: RecordingId) =>
      context.db.orm
        .select({ pcm: recording_chunks.pcm })
        .from(recording_chunks)
        .where(eq(recording_chunks.recording_id, id))
        .orderBy(recording_chunks.ordinal)
        .all();

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const notes = yield* Notes;
          const audio = yield* Recordings;
          const first = yield* notes.createNote({ title: 'First' });
          const second = yield* notes.createNote({ title: 'Second' });
          const target = yield* notes.createNote({ title: 'Combined' });
          const original = yield* audio.createRecording(first.id);
          const input = { noteIds: [first.id, second.id], targetNoteId: target.id };

          yield* audio.appendRecording({ id: original.id, samples: [1, -30] });
          yield* audio.appendRecording({ id: original.id, samples: [20] });
          expect(
            (yield* Effect.flip(transaction((tx) => copyNotesInTransaction(tx, input)))).kind
          ).toBe('invalid_input');

          context.db.orm
            .update(recordings)
            .set({ sealed_at: original.updatedAt })
            .where(eq(recordings.id, original.id))
            .run();
          const [copy] = yield* transaction((tx) => copyNotesInTransaction(tx, input));

          assert.ok(copy);
          expect(copy.originalId).toBe(original.id);
          expect(copy.copiedId).not.toBe(original.id);
          const copied = yield* audio.recording(copy.copiedId);

          expect(copied.noteId).toBe(target.id);
          expect(copied.samples).toBe(3n);
          expect(chunks(copied.id)).toStrictEqual(chunks(original.id));
          expect(
            (yield* Effect.flip(audio.appendRecording({ id: copied.id, samples: [2] }))).kind
          ).toBe('invalid_input');
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
