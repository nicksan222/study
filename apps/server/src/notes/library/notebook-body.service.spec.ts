import { expect, onTestFinished, test } from 'vite-plus/test';

import { createTestApp } from '../../../test/testing/create-test-app.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { NotesService } from '../notes.service.ts';
import { NotebookBodyService } from './notebook-body.service.ts';

test('a merged body includes typed fallback text and commits with its caller', async () => {
  const app = await createTestApp();

  onTestFinished(() => app.close());
  const bodies = app.get(NotebookBodyService);
  const notes = app.get(NotesService);
  const db = app.get(DatabaseService);
  const first = notes.create({ title: 'Field observations' });
  const second = notes.create({ title: 'Analysis' });
  const merged = notes.create({ title: 'Report' });

  notes.postMessage({ noteId: first.id, text: 'River depth', requestReply: false });
  bodies.save({ noteId: second.id, text: 'Bridge clearance', expectedVersionId: null });

  expect(() =>
    db.transaction(['notes'], (tx) => {
      bodies.mergeInTransaction(tx, [second.id, first.id], merged.id);

      throw new Error('Merge interrupted');
    })
  ).toThrow('Merge interrupted');
  expect(bodies.body({ noteId: merged.id })).toEqual({ text: '', versionId: null });

  db.transaction(['notes'], (tx) =>
    bodies.mergeInTransaction(tx, [second.id, first.id], merged.id)
  );
  const result = bodies.body({ noteId: merged.id });

  expect(result.text).toBe('River depth\n\nBridge clearance');
  expect(result.versionId).not.toBeNull();
});

test('merging a saved body keeps the merged text independent of later messages', async () => {
  await using app = await createTestApp();
  const notes = app.get(NotesService);
  const first = notes.create({ title: 'Field observations' });
  const second = notes.create({ title: 'Analysis' });

  notes.postMessage({ noteId: first.id, text: 'River depth', requestReply: false });
  notes.saveBody({ noteId: second.id, text: 'Bridge clearance', expectedVersionId: null });

  const merged = await notes.mergeNotes({
    noteIds: [first.id, second.id],
    intentKey: crypto.randomUUID()
  });
  const body = notes.body({ noteId: merged.id });

  expect(body.text).toBe('River depth\n\nBridge clearance');
  expect(body.versionId).not.toBeNull();

  notes.postMessage({ noteId: merged.id, text: 'Later observation', requestReply: false });
  expect(notes.body({ noteId: merged.id })).toEqual(body);
});
