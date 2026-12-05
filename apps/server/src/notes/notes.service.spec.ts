import { createBlock } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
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
  const physics = projects.create({ name: 'Physics' });
  const first = notes.create({ title: ' First ' });

  clock.adjust(1000);
  const second = notes.create({ title: 'Second', project: physics.id });

  expect(first.title).toBe('First');
  expect(second.projectIds).toStrictEqual([physics.id]);
  expect(() => notes.create({ title: ' ' })).toThrow(invalid);
  expect(() => notes.create({ title: 'x'.repeat(201) })).toThrow(invalid);
  expect(() => notes.create({ title: 'x', project: projectIdSchema.parse(999n) })).toThrow(missing);
  expect(notes.count({})).toBe(2n);
  expect(notes.count({ project: null })).toBe(1n);
  expect(notes.count({ project: physics.id })).toBe(1n);

  const page = notes.list({ limit: 1 });

  expect(page.items.map((note) => note.id)).toStrictEqual([second.id]);
  expect(page.next).toStrictEqual({ updatedAt: second.updatedAt, id: second.id });
  expect(notes.list({ limit: 1, before: page.next! })).toStrictEqual({
    items: [first],
    next: null
  });
  expect(notes.ensureNote({ title: 'First' }).id).toBe(first.id);
  expect(notes.ensureNote({ title: 'First', project: physics.id }).id).not.toBe(first.id);

  const renamed = notes.rename({ id: first.id, title: 'Renamed' });

  expect(renamed).toMatchObject({ title: 'Renamed', titleSource: 'user' });
  expect(() => notes.rename({ id: noteIdSchema.parse(999n), title: 'x' })).toThrow(missing);
  expect(() => notes.get({ id: noteIdSchema.parse(999n) })).toThrow(missing);
  expect(notes.notebookNote(first.id).id).toBe(first.id);
  expect(notes.noteMode(first.id)).toBe('notebook');
});

test('untitled notes reuse an untouched draft and validate their initial body', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const draft = notes.createUntitledNote({});

  expect(draft).toMatchObject({ title: 'New note', titleSource: 'provisional' });
  expect(notes.createUntitledNote({}).id).toBe(draft.id);
  expect(() =>
    notes.createUntitledNote({ initialMessage: { text: ' ', notebookBody: true } })
  ).toThrow(invalid);

  const written = notes.createUntitledNote({
    initialMessage: { text: 'Body', notebookBody: true }
  });

  expect(written.id).toBe(draft.id);
  expect(notes.body({ noteId: written.id }).text).toBe('Body');
  expect(notes.createUntitledNote({}).id).not.toBe(draft.id);
});

test('the notebook body falls back to typed text and saves with optimistic versions', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = notes.create({ title: 'Body' });

  notes.postMessage({ noteId: note.id, text: 'First', requestReply: false });
  notes.postMessage({ noteId: note.id, text: 'Second', requestReply: false });
  expect(notes.body({ noteId: note.id })).toStrictEqual({
    text: 'First\n\nSecond',
    versionId: null
  });

  const saved = notes.saveBody({ noteId: note.id, text: 'Rewritten', expectedVersionId: null });

  expect(saved.versionId).not.toBeNull();
  expect(notes.saveBody({ noteId: note.id, text: 'Rewritten', expectedVersionId: null })).toEqual(
    saved
  );
  expect(() => notes.saveBody({ noteId: note.id, text: 'Stale', expectedVersionId: null })).toThrow(
    invalid
  );

  const next = notes.saveBody({
    noteId: note.id,
    text: 'Again',
    expectedVersionId: saved.versionId
  });

  expect(notes.body({ noteId: note.id })).toStrictEqual(next);
});

test('selection updates require the current revision', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = notes.create({ title: 'Selection' });

  expect(notes.noteSelection({ noteId: note.id })).toStrictEqual({ revision: 0n, targets: [] });
  expect(
    notes.updateNoteSelection({ noteId: note.id, expectedRevision: 0n, targets: [] })
  ).toStrictEqual({ revision: 1n, targets: [] });
  expect(() =>
    notes.updateNoteSelection({ noteId: note.id, expectedRevision: 0n, targets: [] })
  ).toThrow(invalid);
  expect(() => notes.noteSelection({ noteId: noteIdSchema.parse(999n) })).toThrow(missing);
});

test('merges notebooks once per intent and archives the originals', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const pages = app.get(PagesService);
  const first = notes.create({ title: 'First' });
  const second = notes.create({ title: 'Second' });

  notes.saveBody({ noteId: first.id, text: 'Alpha body', expectedVersionId: null });
  notes.saveBody({ noteId: second.id, text: 'Beta body', expectedVersionId: null });
  notes.postMessage({ noteId: second.id, text: 'A question about beta' });
  const page = pages.create({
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

  expect(notes.body({ noteId: merged.id }).text).toBe('Alpha body\n\nBeta body');
  const versions = notes
    .thread({ noteId: merged.id, limit: 100 })
    .items.flatMap((message) => message.versions);

  expect(versions.map((version) => version.text)).toContain('A question about beta');
  expect(
    pages.list({ noteId: merged.id, limit: 10, archived: false }).items.map((item) => item.id)
  ).toStrictEqual([page.id]);

  for (const note of [first, second]) expect(notes.get({ id: note.id }).archivedAt).not.toBeNull();

  expect((await notes.mergeNotes(input)).id).toBe(merged.id);
  await expect(
    notes.mergeNotes({ ...input, noteIds: [second.id, first.id, merged.id] })
  ).rejects.toThrow(invalid);
});
