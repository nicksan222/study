import { createTestApp, TestClock } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import {
  eq,
  note_deletion_correlations,
  note_retired_intents,
  note_run_contexts,
  notes as noteRows,
  sql
} from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { noteIdSchema } from '../../api/ids.ts';
import { NotesService } from '../notes.service.ts';
import { NoteDeletionService } from './note-deletion.service.ts';

const missing = expect.objectContaining({ kind: 'not_found' });

test('deletion removes the note at once, retains its correlations and settles by attempt', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const database = app.get(DatabaseService);
  const note = await notes.create({ title: 'Doomed' });
  const kept = await notes.create({ title: 'Kept' });

  const message = await notes.postMessage({ noteId: note.id, text: 'Secret', requestReply: false });

  await database.transaction([], (tx) =>
    tx.orm
      .insert(note_run_contexts)
      .values({
        request_id: 'request-1',
        note_id: note.id,
        intent_key: 'intent-1',
        intent: '{}',
        snapshot: '{}'
      })
      .run()
  );

  const receipt = await notes.delete({ id: note.id });

  expect(receipt).toMatchObject({ noteId: note.id, status: 'pending', attempt: 1 });
  expect(await notes.delete({ id: note.id })).toStrictEqual(receipt);
  await expect(notes.get({ id: note.id })).rejects.toThrow(missing);
  expect((await notes.get({ id: kept.id })).id).toBe(kept.id);
  await expect(notes.delete({ id: noteIdSchema.parse(999n) })).rejects.toThrow(missing);
  expect(
    await database.read((tx) =>
      tx.orm
        .select({ id: note_deletion_correlations.correlation_id })
        .from(note_deletion_correlations)
        .where(eq(note_deletion_correlations.note_id, note.id))
        .all()
    )
  ).toEqual(
    expect.arrayContaining([
      { id: 'request-1' },
      { id: `question/${message.id}/${message.activeVersionId}` },
      { id: `section-title/${message.id}/${message.activeVersionId}` }
    ])
  );
  expect(
    await database.read(async (tx) => tx.orm.all(sql`SELECT * FROM note_run_contexts`))
  ).toStrictEqual([]);
  expect(
    await database.read((tx) =>
      tx.orm
        .select()
        .from(note_retired_intents)
        .where(eq(note_retired_intents.request_id, 'request-1'))
        .get()
    )
  ).toStrictEqual({
    note_id: note.id,
    intent_key: 'intent-1',
    request_id: 'request-1',
    reason: 'note_deleted'
  });
  expect(
    await database.read((tx) =>
      tx.orm.select().from(noteRows).where(eq(noteRows.id, note.id)).all()
    )
  ).toStrictEqual([]);

  const failed = await app
    .get(NoteDeletionService)
    .failNoteDeletion({ noteId: note.id, attempt: 1, errorKind: 'transient' });

  expect(failed).toMatchObject({ status: 'failed', errorKind: 'transient' });
  const retried = await notes.retryNoteDeletion({ id: note.id });

  expect(retried).toMatchObject({ status: 'pending', attempt: 2, errorKind: null });
  expect(
    await app.get(NoteDeletionService).finishNoteDeletion({ noteId: note.id, attempt: 1 })
  ).toStrictEqual(retried);

  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: 'notes.deletion' });

  expect(runs).toHaveLength(2);
  await Promise.all(runs.map((run) => control.result(run.id)));
  expect(await notes.noteDeletion({ id: note.id })).toMatchObject({
    status: 'completed',
    attempt: 2,
    completedAt: expect.any(BigInt)
  });
  expect((await notes.retryNoteDeletion({ id: note.id })).attempt).toBe(2);
  await expect(notes.noteDeletion({ id: kept.id })).rejects.toThrow(missing);
});
