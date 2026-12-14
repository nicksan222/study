import { createTestApp, TestClock } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';

import { noteIdSchema } from '../../api/ids.ts';
import { NotesRepository } from '../notes.repository.ts';
import { NotesService } from '../notes.service.ts';
import { notebookBodyCaptureKey } from '../support/notebook-body.shared.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

test('messages post, edit, switch versions and delete within their note', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = notes.create({ title: 'Thread' });
  const posted = notes.postMessage({ noteId: note.id, text: ' Hello ', requestReply: false });

  expect(posted.versions.map((version) => version.text)).toStrictEqual(['Hello']);
  expect(() => notes.postMessage({ noteId: note.id, text: ' ' })).toThrow(invalid);
  expect(() => notes.postMessage({ noteId: noteIdSchema.parse(999n), text: 'x' })).toThrow(missing);

  const edited = notes.editMessage({
    messageId: posted.id,
    text: 'Hello again',
    expectedActiveVersionId: posted.activeVersionId!
  });

  expect(edited.versions.map((version) => version.origin)).toStrictEqual(['typed', 'edited']);
  expect(() =>
    notes.editMessage({
      messageId: posted.id,
      text: 'Stale',
      expectedActiveVersionId: posted.activeVersionId!
    })
  ).toThrow(invalid);

  const restored = notes.setActiveVersion({
    messageId: posted.id,
    versionId: posted.activeVersionId!
  });

  expect(restored.activeVersionId).toBe(posted.activeVersionId);
  const pruned = notes.deleteMessageVersion({
    messageId: posted.id,
    versionId: posted.activeVersionId!
  });

  expect(pruned.activeVersionId).toBe(edited.activeVersionId);
  expect(() =>
    notes.deleteMessageVersion({ messageId: posted.id, versionId: edited.activeVersionId! })
  ).toThrow(invalid);

  const described = notes.updateMessageDescription({
    messageId: posted.id,
    description: ' Greeting ',
    expectedDescription: null
  });

  expect(described.description).toBe('Greeting');
  expect(() =>
    notes.updateMessageDescription({
      messageId: posted.id,
      description: 'Other',
      expectedDescription: null
    })
  ).toThrow(invalid);
  expect(
    notes.messageVersionCitations({
      noteId: note.id,
      messageId: posted.id,
      versionId: edited.activeVersionId!
    }).citations
  ).toStrictEqual([]);
  expect(() =>
    notes.messageVersionCitations({
      noteId: notes.create({ title: 'Other' }).id,
      messageId: posted.id,
      versionId: edited.activeVersionId!
    })
  ).toThrow(missing);
  expect(notes.deleteMessage({ id: posted.id })).toBe(true);
  expect(notes.deleteMessage({ id: posted.id })).toBe(false);
  expect(() => notes.message({ id: posted.id })).toThrow(missing);
});

test('offline edits with the same version number remain selectable in a stable history', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const repository = app.get(NotesRepository);
  const note = notes.create({ title: 'Field notes' });
  const original = notes.postMessage({ noteId: note.id, text: 'Start', requestReply: false });
  const messageId = original.id;
  const local = notes.editMessage({
    messageId,
    text: 'Desktop',
    expectedActiveVersionId: original.activeVersionId!
  });

  // The other device edited the same base offline and pushed last.
  const remoteId = app.get(DatabaseService).transaction(['notes'], (tx) =>
    repository.insertSelectedVersion(tx, {
      message_id: messageId,
      based_on: original.activeVersionId,
      number: 2n,
      origin: 'edited',
      status: 'complete',
      text: 'Browser',
      created_at: original.createdAt
    })
  );
  const localId = local.activeVersionId!;
  const merged = notes.message({ id: messageId });

  expect(merged.activeVersionId).toBe(remoteId);
  expect(merged.versions).toMatchObject([
    { id: original.activeVersionId, number: 1n, text: 'Start' },
    { id: localId, number: 2n, text: 'Desktop' },
    { id: remoteId, number: 3n, text: 'Browser' }
  ]);

  for (const versionId of [localId, remoteId]) {
    const selected = notes.setActiveVersion({ messageId, versionId });

    expect(selected.activeVersionId).toBe(versionId);
    expect(selected.versions).toStrictEqual(merged.versions);
  }
});

test('capture keys replay the same note and reject conflicting or reserved captures', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = notes.create({ title: 'Captures' });
  const capture = { noteId: note.id, text: 'Once', captureKey: 'k/1', requestReply: false };
  const first = notes.postMessage(capture);

  expect(notes.postMessage(capture).id).toBe(first.id);
  expect(() => notes.postMessage({ ...capture, text: 'Twice' })).toThrow(invalid);
  expect(() => notes.postMessage({ ...capture, requestReply: true })).toThrow(invalid);
  expect(() => notes.postMessage({ ...capture, captureKey: notebookBodyCaptureKey })).toThrow(
    invalid
  );
});

test('threads page from the newest message and hide archived items', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = notes.create({ title: 'Paged' });
  const ids = ['one', 'two', 'three'].map(
    (text) => notes.postMessage({ noteId: note.id, text, requestReply: false }).id
  );
  const latest = notes.thread({ noteId: note.id, limit: 2 });

  expect(latest.items.map((message) => message.id)).toStrictEqual(ids.slice(1));
  expect(latest.next).toBe(ids[1]);
  expect(notes.thread({ noteId: note.id, limit: 2, before: latest.next! })).toMatchObject({
    next: null
  });

  notes.setItemArchived({
    noteId: note.id,
    target: { kind: 'message', id: ids[0]! },
    archived: true
  });
  expect(notes.thread({ noteId: note.id, limit: 10 }).items).toHaveLength(2);
  expect(notes.archivedItems({ noteId: note.id })).toStrictEqual([
    expect.objectContaining({ target: { kind: 'message', id: ids[0] }, name: 'one' })
  ]);
  notes.setItemArchived({
    noteId: note.id,
    target: { kind: 'message', id: ids[0]! },
    archived: false
  });
  expect(notes.archivedItems({ noteId: note.id })).toStrictEqual([]);
});
