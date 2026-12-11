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

function createNote(database: DatabaseService, title: string) {
  return database.transaction(['notes'], (tx) =>
    tx.orm
      .insert(notes)
      .values({ title, title_source: 'user', created_at: 1n, updated_at: 1n })
      .returning({ id: notes.id })
      .get()
  );
}

function postedEvents(database: DatabaseService): unknown[] {
  return database
    .read((tx) =>
      tx.orm
        .select({ payload: workflowEvents.payload })
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'RecordingPostRequested'))
        .all()
    )
    .map(({ payload }) => JSON.parse(payload));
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

  test('dictation appends ordered audio and pages open recordings newest first', () => {
    const note = createNote(database, 'Lecture');

    expect(() => recordings.create(noteIdSchema.parse(9999n))).toThrow(missing);
    const first = recordings.create(note.id);
    const second = recordings.create(note.id);

    expect(first).toMatchObject({ noteId: note.id, samples: 0n, startedAt: 1000n });
    clock.adjust(5000);
    recordings.append({ id: first.id, samples: [-32768, 0] });
    recordings.append({ id: first.id, samples: [32767] });
    expect(recordings.get(first.id)).toMatchObject({ samples: 3n, updatedAt: 1005n });

    expect(recordings.list({ limit: 2 })).toStrictEqual({
      items: [second, { ...first, samples: 3n, updatedAt: 1005n }],
      next: null
    });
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
    expect(() => recordings.get(second.id)).toThrow(missing);
    const chunks = database.read((tx) => tx.orm.select().from(recording_chunks).all());

    expect(chunks).toHaveLength(2);
  });

  test('posting freezes a recording, emits one request and is idempotent', () => {
    const note = createNote(database, 'Lecture');
    const other = createNote(database, 'Other');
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

    expect(post).toStrictEqual({
      requestId: expect.any(String),
      recordingId: recording.id,
      noteId: note.id,
      sourceId: null,
      messageId: null
    });
    expect(recordings.postRecording(input)).toStrictEqual(post);
    expect(() => recordings.postRecording({ ...input, name: 'changed.wav' })).toThrow(invalid);
    expect(recordings.recordingPost({ requestId: post.requestId })).toStrictEqual(post);
    expect(postedEvents(database)).toStrictEqual([
      expect.objectContaining({
        requestId: post.requestId,
        eventId: post.requestId,
        correlationId: post.requestId,
        recordingId: String(recording.id)
      })
    ]);

    const snapshot = recordings.recordingPostSnapshot({ requestId: post.requestId });

    expect(snapshot).toMatchObject({
      ...post,
      name: 'lecture.wav',
      durationMs: 0,
      projectId: null
    });
    expect([...snapshot.bytes.subarray(0, 4)]).toStrictEqual([...new TextEncoder().encode('RIFF')]);
    expect([...snapshot.bytes.subarray(44)]).toStrictEqual([0, 128, 0, 0, 255, 127]);

    expect(() => recordings.append({ id: recording.id, samples: [1] })).toThrow(invalid);
    expect(() => recordings.delete(recording.id)).toThrow(invalid);
    expect(() => recordings.recordingPost({ requestId: 'unknown' })).toThrow(missing);
  });

  test('a failed event write leaves no post behind', () => {
    const note = createNote(database, 'Lecture');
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
    const posts = database.read((tx) => tx.orm.select().from(recording_posts).all());

    expect(posts).toHaveLength(0);
    recordings.append({ id: recording.id, samples: [3] });
    expect(recordings.get(recording.id).samples).toBe(3n);
  });

  test('merging copies finished recordings as sealed snapshots and refuses open ones', () => {
    const note = createNote(database, 'Lecture');
    const target = createNote(database, 'Merged');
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
