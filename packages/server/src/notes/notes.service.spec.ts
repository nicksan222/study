import { createBlock } from '@study/server/api';
import { createTestApp, TestClock } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { noteIdSchema, projectIdSchema } from '../api/ids.ts';
import { PagesService } from '../pages/pages.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { NotesService } from './notes.service.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

test('creates, renames, filters by collection and pages by recency', async () => {
  const clock = new TestClock(1_000_000);
  await using app = await createTestApp({ clock });
  const notes = app.get(NotesService);
  const projects = app.get(ProjectsService);
  const physics = await projects.create({ name: 'Physics' });
  const first = await notes.create({ title: ' First ' });

  clock.adjust(1000);
  const second = await notes.create({ title: 'Second', project: physics.id });

  expect(first.title).toBe('First');
  expect(second.projectIds).toStrictEqual([physics.id]);
  await expect(notes.create({ title: ' ' })).rejects.toThrow(invalid);
  await expect(notes.create({ title: 'x'.repeat(201) })).rejects.toThrow(invalid);
  await expect(notes.create({ title: 'x', project: projectIdSchema.parse(999n) })).rejects.toThrow(
    missing
  );
  expect(await notes.count({})).toBe(2n);
  expect(await notes.count({ project: null })).toBe(1n);
  expect(await notes.count({ project: physics.id })).toBe(1n);

  const page = await notes.list({ limit: 1 });

  expect(page.items).toStrictEqual([second]);
  expect(page.next).toStrictEqual({ updatedAt: second.updatedAt, id: second.id });
  expect(await notes.list({ limit: 1, before: page.next! })).toStrictEqual({
    items: [first],
    next: null
  });
  expect((await notes.ensureNote({ title: 'First' })).id).toBe(first.id);
  expect((await notes.ensureNote({ title: 'First', project: physics.id })).id).not.toBe(first.id);

  const renamed = await notes.rename({ id: first.id, title: 'Renamed' });

  expect(renamed).toMatchObject({ title: 'Renamed', titleSource: 'user' });
  await expect(notes.rename({ id: noteIdSchema.parse(999n), title: 'x' })).rejects.toThrow(missing);
  await expect(notes.get({ id: noteIdSchema.parse(999n) })).rejects.toThrow(missing);
  expect((await notes.notebookNote(first.id)).id).toBe(first.id);
  expect(await notes.noteMode(first.id)).toBe('notebook');
});

test('untitled notes reuse an untouched draft and validate their initial body', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const draft = await notes.createUntitledNote({});

  expect(draft).toMatchObject({ title: 'New note', titleSource: 'provisional' });
  expect((await notes.createUntitledNote({})).id).toBe(draft.id);
  await expect(
    notes.createUntitledNote({ initialMessage: { text: ' ', notebookBody: true } })
  ).rejects.toThrow(invalid);

  const written = await notes.createUntitledNote({
    initialMessage: { text: 'Body', notebookBody: true }
  });

  expect(written.id).toBe(draft.id);
  expect((await notes.body({ noteId: written.id })).text).toBe('Body');
  expect((await notes.createUntitledNote({})).id).not.toBe(draft.id);
});

test('the notebook body falls back to typed text and saves with optimistic versions', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = await notes.create({ title: 'Body' });

  await notes.postMessage({ noteId: note.id, text: 'First', requestReply: false });
  await notes.postMessage({ noteId: note.id, text: 'Second', requestReply: false });
  expect(await notes.body({ noteId: note.id })).toStrictEqual({
    text: 'First\n\nSecond',
    versionId: null
  });

  const saved = await notes.saveBody({
    noteId: note.id,
    text: 'Rewritten',
    expectedVersionId: null
  });

  expect(saved.versionId).not.toBeNull();
  expect(
    await notes.saveBody({ noteId: note.id, text: 'Rewritten', expectedVersionId: null })
  ).toEqual(saved);
  await expect(
    notes.saveBody({ noteId: note.id, text: 'Stale', expectedVersionId: null })
  ).rejects.toThrow(invalid);

  const next = await notes.saveBody({
    noteId: note.id,
    text: 'Again',
    expectedVersionId: saved.versionId
  });

  expect(await notes.body({ noteId: note.id })).toStrictEqual(next);
});

test('selection updates require the current revision', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = await notes.create({ title: 'Selection' });

  expect(await notes.noteSelection({ noteId: note.id })).toStrictEqual({
    revision: 0n,
    targets: []
  });
  expect(
    await notes.updateNoteSelection({ noteId: note.id, expectedRevision: 0n, targets: [] })
  ).toStrictEqual({ revision: 1n, targets: [] });
  await expect(
    notes.updateNoteSelection({ noteId: note.id, expectedRevision: 0n, targets: [] })
  ).rejects.toThrow(invalid);
  await expect(notes.noteSelection({ noteId: noteIdSchema.parse(999n) })).rejects.toThrow(missing);
});

test('merges notebooks once per intent and archives the originals', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const pages = app.get(PagesService);
  const first = await notes.create({ title: 'First' });
  const second = await notes.create({ title: 'Second' });

  await notes.saveBody({ noteId: first.id, text: 'Alpha body', expectedVersionId: null });
  await notes.saveBody({ noteId: second.id, text: 'Beta body', expectedVersionId: null });
  await notes.postMessage({ noteId: second.id, text: 'A question about beta' });
  const page = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Linked',
    noteId: first.id,
    document: {
      blocks: [
        createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: 'Linked', marks: [] }] })
      ],
      meta: {
        extractor: null,
        extractorVersion: 1,
        provider: null,
        durationMs: null,
        pageCount: null,
        refiners: [],
        waitingFor: [],
        corrected: false,
        omissions: []
      }
    }
  });
  const input = { noteIds: [first.id, second.id], intentKey: crypto.randomUUID() };
  const merged = await notes.mergeNotes(input);

  expect((await notes.body({ noteId: merged.id })).text).toBe('Alpha body\n\nBeta body');
  const versions = (await notes.thread({ noteId: merged.id, limit: 100 })).items.flatMap(
    (message) => message.versions
  );

  expect(versions.map((version) => version.text)).toContain('A question about beta');
  expect(
    (await pages.list({ noteId: merged.id, limit: 10, archived: false })).items.map(
      (item) => item.id
    )
  ).toStrictEqual([page.id]);

  for (const note of [first, second])
    expect((await notes.get({ id: note.id })).archivedAt).not.toBeNull();

  expect((await notes.mergeNotes(input)).id).toBe(merged.id);
  await expect(
    notes.mergeNotes({ ...input, noteIds: [second.id, first.id, merged.id] })
  ).rejects.toThrow(invalid);
});
