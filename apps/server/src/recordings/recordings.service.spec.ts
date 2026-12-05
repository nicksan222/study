import type { NoteId, RecordingId } from '@study/contracts';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { sql } from '../core/database/index.ts';
import { NotesService } from '../notes/notes.service.ts';
import { RecordingsService } from './recordings.service.ts';

const apps: TestApp[] = [];

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

async function open() {
  const clock = new TestClock(1_000_000);
  const app = await createTestApp({ clock });

  apps.push(app);

  return {
    app,
    clock,
    recordings: app.get(RecordingsService),
    notes: app.get(NotesService),
    database: app.get(DatabaseService)
  };
}

function count(app: TestApp, table: string): number {
  return app
    .get(DatabaseService)
    .read((tx) =>
      Number(tx.orm.all<{ n: bigint }>(sql.raw(`SELECT count(*) AS n FROM ${table}`))[0]!.n)
    );
}

function postedEvents(app: TestApp): { requestId: string; recordingId: string }[] {
  return app
    .get(DatabaseService)
    .read((tx) =>
      tx.orm.all<{ payload: string }>(
        sql`SELECT payload FROM workflow_events WHERE type = 'RecordingPostRequested'`
      )
    )
    .map((row) => JSON.parse(row.payload));
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('RecordingsService', () => {
  test('dictation appends ordered audio and pages open recordings newest first', async () => {
    const { app, clock, recordings, notes } = await open();
    const note = notes.create({ title: 'Lecture' });

    expect(() => recordings.create(9999n as NoteId)).toThrow(missing);
    const first = recordings.create(note.id);
    const second = recordings.create(note.id);

    expect(first).toMatchObject({ noteId: note.id, samples: 0n, startedAt: 1000n });
    clock.adjust(5000);
    recordings.append({ id: first.id, samples: [-32768, 0] });
    recordings.append({ id: first.id, samples: [32767] });
    expect(recordings.get(first.id)).toMatchObject({ samples: 3n, updatedAt: 1005n });
    expect(() => recordings.get(9999n as RecordingId)).toThrow(missing);

    expect(recordings.list({ limit: 1 })).toStrictEqual({
      items: [recordings.get(second.id)],
      next: second.id
    });
    expect(recordings.list({ limit: 1, before: second.id })).toStrictEqual({
      items: [recordings.get(first.id)],
      next: null
    });

    expect(recordings.delete(second.id)).toBe(true);
    expect(recordings.delete(second.id)).toBe(false);
    expect(count(app, 'recording_chunks')).toBe(2);

    const client = await app.client.recordings.get({ id: first.id });

    expect(client.samples).toBe(3n);
  });

  test('posting freezes a recording, emits one request and is idempotent', async () => {
    const { app, recordings, notes } = await open();
    const note = notes.create({ title: 'Lecture' });
    const other = notes.create({ title: 'Other' });
    const recording = recordings.create(note.id);
    const empty = recordings.create(note.id);

    recordings.append({ id: recording.id, samples: [-32768, 0, 32767] });
    expect(() =>
      recordings.postRecording({ note: other.id, recording: recording.id, name: 'x.wav' })
    ).toThrow(invalid);
    expect(() =>
      recordings.postRecording({ note: note.id, recording: empty.id, name: 'x.wav' })
    ).toThrow(invalid);

    const input = { note: note.id, recording: recording.id, name: ' lecture.wav ' };
    const post = recordings.postRecording(input);

    expect(post).toMatchObject({ recordingId: recording.id, sourceId: null, messageId: null });
    expect(recordings.postRecording(input)).toStrictEqual(post);
    expect(() => recordings.postRecording({ ...input, name: 'changed.wav' })).toThrow(invalid);
    expect(recordings.recordingPost({ requestId: post.requestId })).toStrictEqual(post);
    expect(postedEvents(app)).toStrictEqual([
      expect.objectContaining({
        requestId: post.requestId,
        eventId: post.requestId,
        correlationId: post.requestId,
        recordingId: String(recording.id)
      })
    ]);

    const snapshot = recordings.recordingPostSnapshot({ requestId: post.requestId });

    expect(snapshot).toMatchObject({ name: 'lecture.wav', durationMs: 0, projectId: null });
    expect([...snapshot.bytes.subarray(0, 4)]).toStrictEqual([...new TextEncoder().encode('RIFF')]);
    expect([...snapshot.bytes.subarray(44)]).toStrictEqual([0, 128, 0, 0, 255, 127]);

    expect(() => recordings.append({ id: recording.id, samples: [1] })).toThrow(invalid);
    expect(() => recordings.delete(recording.id)).toThrow(invalid);
    expect(() => recordings.recordingPost({ requestId: 'unknown' })).toThrow(missing);
  });

  test('a failed event write leaves no post behind', async () => {
    const { app, recordings, notes, database } = await open();
    const note = notes.create({ title: 'Lecture' });
    const recording = recordings.create(note.id);

    recordings.append({ id: recording.id, samples: [1, 2] });
    database.transaction([], (tx) =>
      tx.orm.run(
        sql`CREATE TRIGGER fail_recording_event BEFORE INSERT ON workflow_events WHEN NEW.type = 'RecordingPostRequested' BEGIN SELECT RAISE(ABORT, 'unavailable'); END`
      )
    );
    expect(() =>
      recordings.postRecording({ note: note.id, recording: recording.id, name: 'a.wav' })
    ).toThrow();
    expect(count(app, 'recording_posts')).toBe(0);
    recordings.append({ id: recording.id, samples: [3] });
    expect(recordings.get(recording.id).samples).toBe(3n);
  });

  test('merging copies finished recordings as sealed snapshots and refuses open ones', async () => {
    const { recordings, notes, database } = await open();
    const note = notes.create({ title: 'Lecture' });
    const target = notes.create({ title: 'Merged' });
    const unsealed = recordings.create(note.id);

    recordings.append({ id: unsealed.id, samples: [5, 6] });
    const copyOpen = (tx: Transaction) =>
      recordings.copyNotes(tx, { noteIds: [note.id], targetNoteId: target.id });

    expect(() => database.transaction(['recordings'], copyOpen)).toThrow(invalid);

    const sealed = database.transaction(['recordings'], (tx) => {
      tx.orm.run(sql`UPDATE recordings SET sealed_at = updated_at WHERE id = ${unsealed.id}`);

      return recordings.copyNotes(tx, { noteIds: [note.id], targetNoteId: target.id });
    });
    const [copy] = sealed;

    expect(sealed).toStrictEqual([{ originalId: unsealed.id, copiedId: expect.any(BigInt) }]);
    expect(recordings.get(copy!.copiedId)).toMatchObject({ noteId: target.id, samples: 2n });
    expect(() => recordings.append({ id: copy!.copiedId, samples: [1] })).toThrow(invalid);
    expect(() => recordings.delete(copy!.copiedId)).toThrow(invalid);
    expect(() =>
      recordings.postRecording({ note: target.id, recording: copy!.copiedId, name: 'b.wav' })
    ).toThrow(invalid);
  });
});
