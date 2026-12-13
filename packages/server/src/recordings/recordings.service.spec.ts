import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import {
  eq,
  notes,
  recording_chunks,
  recording_posts,
  sql,
  workflowEvents
} from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { OutboxModule } from '#core/outbox/outbox.module';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { TestClock } from '../../test/testing/test-clock.ts';
import { noteIdSchema } from '../api/ids.ts';
import { RecordingsRepository } from './recordings.repository.ts';
import { RecordingsService } from './recordings.service.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

async function createNote(database: DatabaseService, title: string) {
  return database.transaction(['notes'], (tx) =>
    tx.orm
      .insert(notes)
      .values({ title, title_source: 'user', created_at: 1n, updated_at: 1n })
      .returning({ id: notes.id })
      .get()
  );
}

async function postedEvents(database: DatabaseService): Promise<unknown[]> {
  return (
    await database.read((tx) =>
      tx.orm
        .select({ payload: workflowEvents.payload })
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'RecordingPostRequested'))
        .all()
    )
  ).map(({ payload }) => JSON.parse(payload));
}

describe('RecordingsService', () => {
  let module: TestingModule;
  let clock: TestClock;
  let recordings: RecordingsService;
  let database: DatabaseService;

  beforeEach(async () => {
    clock = new TestClock(1_000_000);
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot(), OutboxModule.forRoot({})],
      providers: [RecordingsRepository, RecordingsService]
    })
      .overrideProvider(Clock)
      .useValue(clock)
      .overrideProvider(OutboxDispatcher)
      .useValue({})
      .compile();
    module.useLogger(false);
    await module.init();
    recordings = module.get(RecordingsService);
    database = module.get(DatabaseService);
  });

  afterEach(async () => module.close());

  test('dictation appends ordered audio and pages open recordings newest first', async () => {
    const note = await createNote(database, 'Lecture');

    await expect(recordings.create(noteIdSchema.parse(9999n))).rejects.toThrow(missing);
    const first = await recordings.create(note.id);
    const second = await recordings.create(note.id);

    expect(first).toMatchObject({ noteId: note.id, samples: 0n, startedAt: 1000n });
    clock.adjust(5000);
    await recordings.append({ id: first.id, samples: [-32768, 0] });
    await recordings.append({ id: first.id, samples: [32767] });
    expect(await recordings.get(first.id)).toMatchObject({ samples: 3n, updatedAt: 1005n });

    expect(await recordings.list({ limit: 2 })).toStrictEqual({
      items: [second, { ...first, samples: 3n, updatedAt: 1005n }],
      next: null
    });
    expect(await recordings.list({ limit: 1 })).toStrictEqual({
      items: [await recordings.get(second.id)],
      next: second.id
    });
    expect(await recordings.list({ limit: 1, before: second.id })).toStrictEqual({
      items: [await recordings.get(first.id)],
      next: null
    });

    expect(await recordings.delete(second.id)).toBe(true);
    expect(await recordings.delete(second.id)).toBe(false);
    await expect(recordings.get(second.id)).rejects.toThrow(missing);
    const chunks = await database.read((tx) => tx.orm.select().from(recording_chunks).all());

    expect(chunks).toHaveLength(2);
  });

  test('posting freezes a recording, emits one request and is idempotent', async () => {
    const note = await createNote(database, 'Lecture');
    const other = await createNote(database, 'Other');
    const recording = await recordings.create(note.id);
    const empty = await recordings.create(note.id);

    await recordings.append({ id: recording.id, samples: [-32768, 0, 32767] });
    await expect(
      recordings.postRecording({ note: other.id, recording: recording.id, name: 'x.wav' })
    ).rejects.toThrow(invalid);
    await expect(
      recordings.postRecording({ note: note.id, recording: empty.id, name: 'x.wav' })
    ).rejects.toThrow(invalid);

    const input = { note: note.id, recording: recording.id, name: ' lecture.wav ' };
    const post = await recordings.postRecording(input);

    expect(post).toStrictEqual({
      requestId: expect.any(String),
      recordingId: recording.id,
      noteId: note.id,
      sourceId: null,
      messageId: null
    });
    expect(await recordings.postRecording(input)).toStrictEqual(post);
    await expect(recordings.postRecording({ ...input, name: 'changed.wav' })).rejects.toThrow(
      invalid
    );
    expect(await recordings.recordingPost({ requestId: post.requestId })).toStrictEqual(post);
    expect(await postedEvents(database)).toStrictEqual([
      expect.objectContaining({
        requestId: post.requestId,
        eventId: post.requestId,
        correlationId: post.requestId,
        recordingId: String(recording.id)
      })
    ]);

    const snapshot = await recordings.recordingPostSnapshot({ requestId: post.requestId });

    expect(snapshot).toMatchObject({
      ...post,
      name: 'lecture.wav',
      durationMs: 0,
      projectId: null
    });
    expect([...snapshot.bytes.subarray(0, 4)]).toStrictEqual([...new TextEncoder().encode('RIFF')]);
    expect([...snapshot.bytes.subarray(44)]).toStrictEqual([0, 128, 0, 0, 255, 127]);

    await expect(recordings.append({ id: recording.id, samples: [1] })).rejects.toThrow(invalid);
    await expect(recordings.delete(recording.id)).rejects.toThrow(invalid);
    await expect(recordings.recordingPost({ requestId: 'unknown' })).rejects.toThrow(missing);
  });

  test('a failed event write leaves no post behind', async () => {
    const note = await createNote(database, 'Lecture');
    const recording = await recordings.create(note.id);

    await recordings.append({ id: recording.id, samples: [1, 2] });
    await database.transaction([], async (tx) =>
      tx.orm.run(
        sql`CREATE TRIGGER fail_recording_event BEFORE INSERT ON workflow_events WHEN NEW.type = 'RecordingPostRequested' BEGIN SELECT RAISE(ABORT, 'unavailable'); END`
      )
    );
    await expect(
      recordings.postRecording({ note: note.id, recording: recording.id, name: 'a.wav' })
    ).rejects.toThrow();
    const posts = await database.read((tx) => tx.orm.select().from(recording_posts).all());

    expect(posts).toHaveLength(0);
    await recordings.append({ id: recording.id, samples: [3] });
    expect((await recordings.get(recording.id)).samples).toBe(3n);
  });

  test('merging copies finished recordings as sealed snapshots and refuses open ones', async () => {
    const note = await createNote(database, 'Lecture');
    const target = await createNote(database, 'Merged');
    const unsealed = await recordings.create(note.id);

    await recordings.append({ id: unsealed.id, samples: [5, 6] });
    const copyOpen = (tx: Transaction) =>
      recordings.copyNotes(tx, { noteIds: [note.id], targetNoteId: target.id });

    await expect(database.transaction(['recordings'], copyOpen)).rejects.toThrow(invalid);

    const sealed = await database.transaction(['recordings'], async (tx) => {
      await tx.orm.run(sql`UPDATE recordings SET sealed_at = updated_at WHERE id = ${unsealed.id}`);

      return recordings.copyNotes(tx, { noteIds: [note.id], targetNoteId: target.id });
    });
    const [copy] = sealed;

    expect(sealed).toStrictEqual([{ originalId: unsealed.id, copiedId: expect.any(BigInt) }]);
    expect(await recordings.get(copy!.copiedId)).toMatchObject({ noteId: target.id, samples: 2n });
    await expect(recordings.append({ id: copy!.copiedId, samples: [1] })).rejects.toThrow(invalid);
    await expect(recordings.delete(copy!.copiedId)).rejects.toThrow(invalid);
    await expect(
      recordings.postRecording({ note: target.id, recording: copy!.copiedId, name: 'b.wav' })
    ).rejects.toThrow(invalid);
  });
});
