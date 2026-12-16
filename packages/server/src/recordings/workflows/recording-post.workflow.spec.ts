import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { NotesService } from '../../notes/notes.service.ts';
import { SourcesService } from '../../sources/sources.service.ts';
import { encodePcm, encodeRecordingWav } from '../codecs/audio.codec.ts';
import { recordingPostSchema } from '../entities/recording.entity.ts';
import { RecordingsService } from '../recordings.service.ts';

const apps: TestApp[] = [];

async function open() {
  const app = await createTestApp({ clock: new TestClock(1_000_000) });

  apps.push(app);

  return { app, recordings: app.get(RecordingsService), notes: app.get(NotesService) };
}

/** Dispatches pending events and waits for every post run to settle with its output. */
async function settle(app: TestApp) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: 'recordings.post' });

  return Promise.allSettled(runs.map((run) => control.resultOf(run.id, recordingPostSchema)));
}

async function count(app: TestApp, table: string): Promise<number> {
  return app
    .get(DatabaseService)
    .read(async (tx) =>
      Number((await tx.orm.all<{ n: bigint }>(sql.raw(`SELECT count(*) AS n FROM ${table}`)))[0]!.n)
    );
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('RecordingPostWorkflow', () => {
  test('imports the recording as a source and attaches it to the note once', async () => {
    const { app, recordings, notes } = await open();
    const note = await notes.create({ title: 'Lecture' });
    const recording = await recordings.create(note.id);

    await recordings.append({ id: recording.id, samples: [-32768, 0, 32767] });
    const post = await recordings.postRecording({
      note: note.id,
      recording: recording.id,
      name: 'lecture.wav'
    });
    const [run] = await settle(app);

    expect(run?.status === 'fulfilled' ? run.value : run).toMatchObject({
      requestId: post.requestId,
      sourceId: expect.any(BigInt),
      messageId: expect.any(BigInt)
    });
    const finished = await recordings.recordingPost({ requestId: post.requestId });

    expect(await app.get(SourcesService).get({ id: finished.sourceId! })).toMatchObject({
      kind: 'audio',
      origin: 'recording'
    });
    expect(await count(app, 'sources')).toBe(1);
    expect((await recordings.list({ limit: 10 })).items).toHaveLength(0);

    const reopened = await app.reopen();

    apps.push(reopened);
    await settle(reopened);
    expect(await count(reopened, 'sources')).toBe(1);
    const reopenedRecordings = reopened.get(RecordingsService);

    expect(await reopenedRecordings.recordingPost({ requestId: post.requestId })).toStrictEqual(
      finished
    );
    const target = await reopened.get(NotesService).create({ title: 'Merged' });
    const copies = await reopened
      .get(DatabaseService)
      .transaction(['recordings'], (tx) =>
        reopenedRecordings.copyNotes(tx, { noteIds: [note.id], targetNoteId: target.id })
      );

    expect(copies).toStrictEqual([{ originalId: recording.id, copiedId: expect.any(BigInt) }]);
    expect(await reopenedRecordings.get(copies[0]!.copiedId)).toMatchObject({
      noteId: target.id,
      samples: 3n
    });
  });

  test('replays a committed audio capture across restart and rejects changed bytes', async () => {
    const { app, notes } = await open();
    const note = await notes.create({ title: 'Recorded evidence' });
    const captured = encodeRecordingWav([encodePcm([1, 2, 3])]);
    const input = {
      noteId: note.id,
      requestId: crypto.randomUUID(),
      projectId: null,
      name: 'recording.wav',
      bytes: captured,
      durationMs: 0
    };
    const first = await app.get(SourcesService).importRecording(input);
    const reopened = await app.reopen();

    apps.push(reopened);
    const sources = reopened.get(SourcesService);
    const changed = encodeRecordingWav([encodePcm([1, -2, 3])]);

    expect(await sources.importRecording(input)).toStrictEqual(first);
    await expect(sources.importRecording({ ...input, bytes: changed })).rejects.toThrow(
      expect.objectContaining({
        kind: 'invalid_input',
        message: 'recording request differs from its receipt'
      })
    );
    expect((await sources.sourceExport({ id: first.id })).bytes).toStrictEqual(captured);
    expect(await count(reopened, 'sources')).toBe(1);
    expect(
      (
        await reopened.get(DatabaseService).read(async (tx) =>
          tx.orm.get<{ total: bigint }>(sql`SELECT count(*) AS total FROM workflow_events
          WHERE type = 'SourceProcessingRequested' AND correlation_id = ${input.requestId}`)
        )
      )?.total
    ).toBe(1n);
  });
});
