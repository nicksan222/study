/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Captures and posts a recording over native RPC, then verifies the worker publishes │
 * │ a WAV-backed source and note message. Repeating the post request returns the             │
 * │ same durable result.                                                                     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: HTTP recording capture hands durable WAV publication to the native worker.    │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the rpc fixture with real SQLite and application resources; fixture cleanup closes  │
 * │ owned resources.                                                                         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect } from 'effect';

test.server.stable(
  'HTTP recording capture hands durable WAV publication to the native worker',
  { timeout: 10000 },
  async ({ rpc, observeUntil, snapshotValues, expect }) => {
    const { client } = rpc;

    await rpc.app.workers.start();
    await rpc.runPromise(
      Effect.gen(function* () {
        const project = yield* client['projects.createProject']({ name: 'Recording' });
        const note = yield* client['notes.createNote']({ project: project.id, title: 'Audio' });
        const recording = yield* client['recordings.createRecording']({ id: note.id });

        yield* client['recordings.appendRecording']({
          id: recording.id,
          samples: [-32768, 0, 32767]
        });
        expect((yield* client['recordings.recording']({ id: recording.id })).samples).toBe(3n);
        const posting = { note: note.id, recording: recording.id, name: 'Lecture.wav' };
        const post = yield* client['recordings.postRecording'](posting);
        const result = yield* observeUntil(
          snapshotValues(client['recordings.recordingPost.live']({ requestId: post.requestId })),
          (value) => value.messageId !== null
        );
        const message = yield* client['notes.message']({ id: result.messageId! });

        expect(message.recordedIn).toBe(result.sourceId);
        expect(message.parts[0]?.sourceId).toBe(result.sourceId);
        expect((yield* client['recordings.recordings']({ limit: 10 })).items).toHaveLength(0);
        expect(yield* client['recordings.postRecording'](posting)).toStrictEqual(result);
        expect((yield* client['notes.thread']({ noteId: note.id, limit: 10 })).items).toHaveLength(
          1
        );
      })
    );
  }
);
