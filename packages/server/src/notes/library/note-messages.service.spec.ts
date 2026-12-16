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
  const note = await notes.create({ title: 'Thread' });
  const posted = await notes.postMessage({ noteId: note.id, text: ' Hello ', requestReply: false });

  expect(posted.versions.map((version) => version.text)).toStrictEqual(['Hello']);
  await expect(notes.postMessage({ noteId: note.id, text: ' ' })).rejects.toThrow(invalid);
  await expect(notes.postMessage({ noteId: noteIdSchema.parse(999n), text: 'x' })).rejects.toThrow(
    missing
  );

  const edited = await notes.editMessage({
    messageId: posted.id,
    text: 'Hello again',
    expectedActiveVersionId: posted.activeVersionId!
  });

  expect(edited.versions.map((version) => version.origin)).toStrictEqual(['typed', 'edited']);
  await expect(
    notes.editMessage({
      messageId: posted.id,
      text: 'Stale',
      expectedActiveVersionId: posted.activeVersionId!
    })
  ).rejects.toThrow(invalid);

  const restored = await notes.setActiveVersion({
    messageId: posted.id,
    versionId: posted.activeVersionId!
  });

  expect(restored.activeVersionId).toBe(posted.activeVersionId);
  const pruned = await notes.deleteMessageVersion({
    messageId: posted.id,
    versionId: posted.activeVersionId!
  });

  expect(pruned.activeVersionId).toBe(edited.activeVersionId);
  await expect(
    notes.deleteMessageVersion({ messageId: posted.id, versionId: edited.activeVersionId! })
  ).rejects.toThrow(invalid);

  const described = await notes.updateMessageDescription({
    messageId: posted.id,
    description: ' Greeting ',
    expectedDescription: null
  });

  expect(described.description).toBe('Greeting');
  await expect(
    notes.updateMessageDescription({
      messageId: posted.id,
      description: 'Other',
      expectedDescription: null
    })
  ).rejects.toThrow(invalid);
  expect(
    (
      await notes.messageVersionCitations({
        noteId: note.id,
        messageId: posted.id,
        versionId: edited.activeVersionId!
      })
    ).citations
  ).toStrictEqual([]);
  await expect(
    notes.messageVersionCitations({
      noteId: (await notes.create({ title: 'Other' })).id,
      messageId: posted.id,
      versionId: edited.activeVersionId!
    })
  ).rejects.toThrow(missing);
  expect(await notes.deleteMessage({ id: posted.id })).toBe(true);
  expect(await notes.deleteMessage({ id: posted.id })).toBe(false);
  await expect(notes.message({ id: posted.id })).rejects.toThrow(missing);
});

test('offline edits with the same version number remain selectable in a stable history', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const repository = app.get(NotesRepository);
  const note = await notes.create({ title: 'Field notes' });
  const original = await notes.postMessage({ noteId: note.id, text: 'Start', requestReply: false });
  const messageId = original.id;
  const local = await notes.editMessage({
    messageId,
    text: 'Desktop',
    expectedActiveVersionId: original.activeVersionId!
  });

  // The other device edited the same base offline and pushed last.
  const remoteId = await app.get(DatabaseService).transaction(['notes'], (tx) =>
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
  const merged = await notes.message({ id: messageId });

  expect(merged.activeVersionId).toBe(remoteId);
  expect(merged.versions).toMatchObject([
    { id: original.activeVersionId, number: 1n, text: 'Start' },
    { id: localId, number: 2n, text: 'Desktop' },
    { id: remoteId, number: 3n, text: 'Browser' }
  ]);

  for (const versionId of [localId, remoteId]) {
    const selected = await notes.setActiveVersion({ messageId, versionId });

    expect(selected.activeVersionId).toBe(versionId);
    expect(selected.versions).toStrictEqual(merged.versions);
  }
});

test('capture keys replay the same note and reject conflicting or reserved captures', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = await notes.create({ title: 'Captures' });
  const capture = { noteId: note.id, text: 'Once', captureKey: 'k/1', requestReply: false };
  const first = await notes.postMessage(capture);

  expect((await notes.postMessage(capture)).id).toBe(first.id);
  await expect(notes.postMessage({ ...capture, text: 'Twice' })).rejects.toThrow(invalid);
  await expect(notes.postMessage({ ...capture, requestReply: true })).rejects.toThrow(invalid);
  await expect(
    notes.postMessage({ ...capture, captureKey: notebookBodyCaptureKey })
  ).rejects.toThrow(invalid);
});

test('threads page from the newest message and hide archived items', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = await notes.create({ title: 'Paged' });
  const ids = await Array.fromAsync(
    ['one', 'two', 'three'],
    async (text) => (await notes.postMessage({ noteId: note.id, text, requestReply: false })).id
  );
  const latest = await notes.thread({ noteId: note.id, limit: 2 });

  expect(latest.items.map((message) => message.id)).toStrictEqual(ids.slice(1));
  expect(latest.next).toBe(ids[1]);
  expect(await notes.thread({ noteId: note.id, limit: 2, before: latest.next! })).toMatchObject({
    next: null
  });

  await notes.setItemArchived({
    noteId: note.id,
    target: { kind: 'message', id: ids[0]! },
    archived: true
  });
  expect((await notes.thread({ noteId: note.id, limit: 10 })).items).toHaveLength(2);
  expect(await notes.archivedItems({ noteId: note.id })).toStrictEqual([
    expect.objectContaining({ target: { kind: 'message', id: ids[0] }, name: 'one' })
  ]);
  await notes.setItemArchived({
    noteId: note.id,
    target: { kind: 'message', id: ids[0]! },
    archived: false
  });
  expect(await notes.archivedItems({ noteId: note.id })).toStrictEqual([]);
});
