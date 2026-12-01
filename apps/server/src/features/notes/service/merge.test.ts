import { sql } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies atomic manual merges preserve independent notebook content and originals. │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Preserves copied content and original notebook ownership.                              │
 * │ - Verifies or enforces atomic merge identity and persistence.                            │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Note stores retain private persistence behind typed transaction participants.            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Layer } from 'effect';

import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { Recordings } from '#server/features/recordings/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import { deletionDocument } from '#testing/material-deletion';

import { Notes } from './index.ts';

const invalid = { kind: 'invalid_input' };

async function notesHost(feature: test.server.Context['feature']) {
  const host = await feature(Layer.mergeAll(Notes.layer, Settings.layer));

  return { host, notes: await host.use(Notes) };
}

test.server.stable(
  'merges independent message histories, archives originals, and queues the title atomically',
  async ({ feature, expect }) => {
    const { host, notes } = await notesHost(feature);
    const first = await notes.createNote({ title: 'First' });
    const second = await notes.createNote({ title: 'Second' });
    const note = await notes.postMessage({
      noteId: first.id,
      text: 'Original',
      requestReply: false
    });
    const merge = () =>
      notes.mergeNotes({ noteIds: [first.id, second.id], intentKey: 'merge-test' });

    await notes.editMessage({ messageId: note.id, text: 'Edited' });
    await notes.postMessage({ noteId: second.id, text: 'Other', requestReply: false });
    const merged = await merge();

    expect(merged.id).not.toBe(first.id);
    expect(merged.archivedAt).toBeNull();
    expect((await notes.note(first.id)).archivedAt).not.toBeNull();
    expect((await notes.note(second.id)).archivedAt).not.toBeNull();
    const history = (await notes.thread({ noteId: merged.id, limit: 100 })).items;

    expect(history.flatMap((m) => m.versions).map((v) => v.text)).toEqual([
      'Original',
      'Edited',
      'Other'
    ]);
    expect(history[0]!.id).not.toBe(note.id);
    await notes.editMessage({ messageId: history[0]!.id, text: 'Merged edit' });
    expect((await notes.message(note.id)).versions.at(-1)?.text).toBe('Edited');
    expect((await merge()).id).toBe(merged.id);
    expect((await notes.notes({ limit: 100 })).items).toHaveLength(3);
    expect(
      host.context.db.orm.all<{ count: bigint }>(
        sql`SELECT count(*) AS count FROM workflow_events WHERE type='NoteTitleRequested' AND json_extract(payload, '$.noteId')=${String(merged.id)}`
      )[0]?.count
    ).toBe(1n);
  }
);

test.server.stable(
  'failed merges roll back copies and archiving, and reject changed intents',
  async ({ feature, expect }) => {
    const { notes } = await notesHost(feature);
    const first = await notes.createNote({ title: 'First' });
    const second = await notes.createNote({ title: 'Second' });

    await notes.postMessage({ noteId: first.id, text: 'Stable', requestReply: false });
    const pending = await notes.postMessage({
      noteId: second.id,
      text: 'Question',
      requestReply: true
    });

    await expect(
      notes.mergeNotes({ noteIds: [first.id, second.id], intentKey: 'failed' })
    ).rejects.toMatchObject(invalid);
    expect((await notes.notes({ limit: 100 })).items).toHaveLength(2);
    expect((await notes.note(first.id)).archivedAt).toBeNull();
    expect((await notes.note(second.id)).archivedAt).toBeNull();
    await expect(
      notes.mergeNotes({ noteIds: [first.id, first.id], intentKey: 'duplicate' })
    ).rejects.toMatchObject(invalid);
    await notes.deleteMessage(pending.id);
    const merged = await notes.mergeNotes({ noteIds: [second.id, first.id], intentKey: 'retry' });

    expect(
      (await notes.mergeNotes({ noteIds: [first.id, second.id], intentKey: 'retry' })).id
    ).toBe(merged.id);
    const third = await notes.createNote({ title: 'Third' });

    for (const intentKey of ['retry', 'new'])
      await expect(
        notes.mergeNotes({ noteIds: [first.id, third.id], intentKey })
      ).rejects.toMatchObject(invalid);
  }
);

test.server.stable(
  'copies attachment memberships once, keeps active links, and preserves attachments-only notes',
  async ({ feature, expect }) => {
    const host = await feature(
      Layer.mergeAll(
        Notes.layer,
        Settings.layer,
        Pages.layer,
        Sources.layer,
        Recordings.layer,
        Projects.layer
      )
    );
    const notes = await host.use(Notes);
    const docs = await host.use(Pages);
    const recordings = await host.use(Recordings);
    const project = await (await host.use(Projects)).createProject({ name: 'Biology' });
    const first = await notes.createNote({ title: 'First', project: project.id });
    const second = await notes.createNote({ title: 'Second' });
    const source = await (
      await host.use(Sources)
    ).createSource({
      name: 'notes.txt',
      bytes: new TextEncoder().encode('Evidence'),
      projectId: null
    });
    const attach = (noteId: typeof first.id) =>
      notes.postMessage({ noteId, text: '', sourceIds: [source.id], requestReply: false });
    const firstMessage = await attach(first.id);

    await attach(second.id);
    const doc = await docs.create({
      noteId: first.id,
      createKey: crypto.randomUUID(),
      title: 'Evidence',
      inputs: [],
      citations: [],
      document: deletionDocument('Evidence')
    });

    await docs.attach({ noteId: second.id, pageId: doc.id });

    for (const target of [
      { kind: 'page' as const, id: doc.id },
      { kind: 'source' as const, id: source.id }
    ])
      await notes.setItemArchived({ noteId: first.id, target, archived: true });

    const recording = await recordings.createRecording(first.id);

    await recordings.appendRecording({ id: recording.id, samples: [1, 2, 3] });
    await expect(
      notes.mergeNotes({ noteIds: [first.id, second.id], intentKey: 'recording-pending' })
    ).rejects.toMatchObject(invalid);
    await recordings.deleteRecording(recording.id);
    const merged = await notes.mergeNotes({
      noteIds: [first.id, second.id],
      intentKey: 'attachments'
    });

    expect(merged.projectIds).toEqual([project.id]);
    const messages = (await notes.thread({ noteId: merged.id, limit: 100 })).items;

    expect(messages).toHaveLength(2);
    expect(messages.every((message) => message.parts[0]?.sourceId === source.id)).toBe(true);
    expect((await notes.message(firstMessage.id)).parts).toHaveLength(0);
    expect(
      (await docs.pages({ noteId: merged.id, archived: false, limit: 100 })).items.map(
        (document) => document.id
      )
    ).toEqual([doc.id]);
    expect(
      (await notes.archivedItems({ noteId: first.id })).some(
        (item) => item.target.kind === 'page' && item.target.id === doc.id
      )
    ).toBe(true);
    const empty = await notes.createNote({ title: 'Empty' });
    const documentsOnly = await notes.createNote({ title: 'Pages only' });

    await docs.attach({ noteId: documentsOnly.id, pageId: doc.id });
    expect(
      (await notes.mergeNotes({ noteIds: [empty.id, documentsOnly.id], intentKey: 'no-messages' }))
        .title
    ).toBe('Empty · Pages only');
  }
);

test.server.stable(
  'merges histories larger than the title context window without losing messages',
  async ({ feature, expect }) => {
    const { notes } = await notesHost(feature);
    const first = await notes.createNote({ title: 'First' });
    const second = await notes.createNote({ title: 'Second' });

    for (const noteId of [first.id, first.id, second.id])
      await notes.postMessage({ noteId, text: 'a'.repeat(90000), requestReply: false });

    const merged = await notes.mergeNotes({ noteIds: [first.id, second.id], intentKey: 'large' });
    const messages = (await notes.thread({ noteId: merged.id, limit: 100 })).items;

    expect(messages).toHaveLength(3);
    expect(messages.every((message) => message.versions[0]?.text.length === 90000)).toBe(true);
    const input = {
      noteId: merged.id,
      intentKey: 'merged-context',
      instruction: '',
      preferences: {}
    };
    const captured = await notes.captureNoteContext(input);

    expect(captured.messages.map((message) => message.messageId)).toEqual(
      messages.slice(-2).map((message) => message.id)
    );
    expect(captured.excludedMessages).toBe(1);
    const boundary = await notes.captureNoteContext({
      ...input,
      intentKey: 'merged-boundary',
      throughMessageId: messages[0]!.id
    });

    expect(boundary.messages.map((message) => message.messageId)).toEqual([messages[0]!.id]);
    const foreign = (await notes.thread({ noteId: first.id, limit: 100 })).items[0]!;

    await expect(
      notes.captureNoteContext({
        ...input,
        intentKey: 'foreign-boundary',
        throughMessageId: foreign.id
      })
    ).rejects.toMatchObject(invalid);
    const extra = await notes.createNote({ title: 'Additional context' });

    await notes.postMessage({ noteId: extra.id, text: 'b'.repeat(30000), requestReply: false });
    await expect(
      notes.captureNoteContext({
        ...input,
        intentKey: 'combined-budget',
        additionalNoteIds: [extra.id]
      })
    ).rejects.toMatchObject({ kind: 'not_enough' });
    const transform = await notes.requestPageTransform({
      contextRequestId: captured.requestId,
      title: 'Merged notes',
      operations: ['structure']
    });

    expect(transform.noteId).toBe(merged.id);
    const asked = await notes.ask({
      noteId: merged.id,
      intentKey: 'merged-ask',
      expectedSelectionRevision: 0n,
      text: 'Summarize the recent notes'
    });
    const askContext = await notes.inspectNoteContext({ requestId: asked.requestId });

    expect(askContext.messages.at(-1)?.messageId).toBe(asked.userMessageId);
    expect(askContext.excludedMessages).toBe(1);
  }
);
