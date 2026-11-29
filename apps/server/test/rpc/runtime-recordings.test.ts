/** @file Verifies recording publication and replay through the HTTP runtime. */

import { test } from '@study/testing';
import { Effect } from 'effect';

test.server.stable(
  'HTTP recording capture hands durable WAV publication to the native worker',
  { timeout: 10000 },
  async ({ rpc: { call, runPromise }, assert: assertions, pollUntil, expect }) => {
    const assert: test.Assert = assertions;

    await call('system.startWorkers', {});
    const project = await call('projects.createProject', { name: 'Recording' });
    const note = await call('notes.createNote', { project: project.id, title: 'Audio' });
    const recording = await call('recordings.createRecording', { id: note.id });

    await call('recordings.appendRecording', {
      id: recording.id,
      samples: [-32768, 0, 32767]
    });
    expect((await call('recordings.recording', { id: recording.id })).samples).toBe(3n);

    const input = { note: note.id, recording: recording.id, name: 'Lecture.wav' };
    const post = await call('recordings.postRecording', input);
    const result = await runPromise(
      pollUntil(
        Effect.promise(() => call('recordings.recordingPost', { requestId: post.requestId })),
        (status) => status.messageId !== null,
        { attempts: 100, interval: '25 millis', message: 'Recording was not posted' }
      )
    );

    assert.ok(result.messageId !== null);
    const message = await call('notes.message', { id: result.messageId });

    expect(message.recordedIn).toBe(result.sourceId);
    expect(message.parts[0]?.sourceId).toBe(result.sourceId);
    expect((await call('recordings.recordings', { limit: 10 })).items).toHaveLength(0);
    expect(await call('recordings.postRecording', input)).toStrictEqual(result);
    expect((await call('notes.thread', { noteId: note.id, limit: 10 })).items).toHaveLength(1);
  }
);
