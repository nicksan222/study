import { createTestApp } from '@study/server/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';

import { NotesService } from '../notes.service.ts';
import { NotebookBodyService } from './notebook-body.service.ts';

test('a merged body includes typed fallback text and commits with its caller', async () => {
  const app = await createTestApp();

  onTestFinished(() => app.close());
  const bodies = app.get(NotebookBodyService);
  const notes = app.get(NotesService);
  const db = app.get(DatabaseService);
  const first = await notes.create({ title: 'Field observations' });
  const second = await notes.create({ title: 'Analysis' });
  const merged = await notes.create({ title: 'Report' });

  await notes.postMessage({ noteId: first.id, text: 'River depth', requestReply: false });
  await bodies.save({ noteId: second.id, text: 'Bridge clearance', expectedVersionId: null });

  await expect(
    db.transaction(['notes'], async (tx) => {
      await bodies.mergeInTransaction(tx, [second.id, first.id], merged.id);

      throw new Error('Merge interrupted');
    })
  ).rejects.toThrow('Merge interrupted');
  expect(await bodies.body({ noteId: merged.id })).toEqual({ text: '', versionId: null });

  await db.transaction(['notes'], (tx) =>
    bodies.mergeInTransaction(tx, [second.id, first.id], merged.id)
  );
  const result = await bodies.body({ noteId: merged.id });

  expect(result.text).toBe('River depth\n\nBridge clearance');
  expect(result.versionId).not.toBeNull();
});

test('merging a saved body keeps the merged text independent of later messages', async () => {
  await using app = await createTestApp();
  const notes = app.get(NotesService);
  const first = await notes.create({ title: 'Field observations' });
  const second = await notes.create({ title: 'Analysis' });

  await notes.postMessage({ noteId: first.id, text: 'River depth', requestReply: false });
  await notes.saveBody({ noteId: second.id, text: 'Bridge clearance', expectedVersionId: null });

  const merged = await notes.mergeNotes({
    noteIds: [first.id, second.id],
    intentKey: crypto.randomUUID()
  });
  const body = await notes.body({ noteId: merged.id });

  expect(body.text).toBe('River depth\n\nBridge clearance');
  expect(body.versionId).not.toBeNull();

  await notes.postMessage({ noteId: merged.id, text: 'Later observation', requestReply: false });
  expect(await notes.body({ noteId: merged.id })).toEqual(body);
});
