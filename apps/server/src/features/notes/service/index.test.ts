import type { NoteId, ProjectId } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Covers note and message pagination, immutable versions, attachment ownership       │
 * │ and snapshots, reply and title context limits, outbox rollback, thread isolation,        │
 * │ validation, and explicit or mention-triggered replies.                                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises pagination, ownership fences, captured context, and atomic outbox behavior.  │
 * │ - Uses database fixtures to verify service-visible invariants and failures.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite uses real SQLite fixtures and service dependencies; domain state remains owned │
 * │ by the feature implementation.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import {
  content_snapshots,
  eq,
  message_versions,
  note_reply_requests,
  notes as noteTable,
  source_processing,
  source_snapshots,
  sources,
  sql,
  workflowEvents
} from '@study/db';
import { decodeEvent } from '@study/server';
import type { ServerContext } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Option } from 'effect';

import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import { deletionDocument } from '#testing/material-deletion';
import { withTestPublication } from '#testing/publication';

import { Notes } from './index.ts';

type Feature = test.server.Context['feature'];

/** Notes and projects over one fresh database. */
async function notesHost(feature: Feature, name = 'Notes') {
  const host = await feature(Layer.mergeAll(Projects.layer, Notes.layer, Settings.layer));
  const project = await (await host.use(Projects)).createProject({ name });

  return { host, notes: await host.use(Notes), project, orm: host.context.db.orm };
}

const invalid = { kind: 'invalid_input' };

/** Database handle used to seed rows the services only read. */
type Orm = ServerContext['db']['orm'];

/** Insert an attachment source row, optionally with an indexed document. */
function attachment(orm: Orm, projectId: ProjectId, name: string, indexed = false) {
  const source = orm
    .insert(sources)
    .values({
      project_id: projectId,
      origin: 'attachment',
      kind: 'text',
      mime: 'text/plain',
      name,
      size_bytes: 1n,
      sha256: Buffer.alloc(32),
      created_at: 1n
    })
    .returning()
    .get();

  if (!indexed) return { source, document: null };

  orm
    .insert(source_snapshots)
    .values({ source_id: source.id, revision: 1n, bytes: Buffer.from('a') })
    .run();
  const document = contentSnapshot(orm, source.id, 1n);

  orm
    .insert(source_processing)
    .values({
      source_id: source.id,
      revision: 1n,
      request_id: 'one',
      published_request_id: 'one',
      document_id: document.id
    })
    .run();

  return { source, document };
}

function contentSnapshot(
  orm: Orm,
  sourceId: (typeof sources.$inferSelect)['id'],
  createdAt: bigint
) {
  return orm
    .insert(content_snapshots)
    .values({
      source_id: sourceId,
      extractor_version: 1n,
      meta: JSON.stringify(deletionDocument('').meta),
      created_at: createdAt
    })
    .returning()
    .get();
}

test.server.stable(
  'notes support normalized creation, bounded pagination and missing reads',
  async ({ feature, expect }) => {
    const { notes, project } = await notesHost(feature, 'Test');
    const first = await notes.createNote({ project: project.id, title: ' First ' });
    const second = await notes.createNote({ project: project.id, title: 'Second' });

    expect(first).toMatchObject({ title: 'First', titleSource: 'user' });
    const page = await notes.notes({ limit: 1 });

    expect(page.items[0]?.id).toBe(second.id);
    expect(page.next).toStrictEqual({ updatedAt: second.updatedAt, id: second.id });
    expect((await notes.notes({ limit: 1, before: page.next! })).items[0]?.id).toBe(first.id);
    const global = await notes.createNote({ title: 'Projectless' });
    const scoped = await notes.notes({ limit: 1, project: project.id });

    expect(scoped.items.map((item) => item.id)).toStrictEqual([second.id]);
    expect(
      (await notes.notes({ limit: 1, project: project.id, before: scoped.next! })).items.map(
        (item) => item.id
      )
    ).toStrictEqual([first.id]);
    expect(
      (await notes.notes({ limit: 100, project: null })).items.map((item) => item.id)
    ).toStrictEqual([global.id]);
    expect((await notes.notes({ limit: 1 })).items[0]?.id).toBe(global.id);
    const absent = 999n as NoteId;

    expect(Option.isNone(await notes.findNote(absent))).toBe(true);
    await expect(notes.note(absent)).rejects.toMatchObject({ kind: 'not_found' });
    await expect(notes.createNote({ project: project.id, title: ' ' })).rejects.toMatchObject(
      invalid
    );
  }
);

test.server.stable(
  'messages retain immutable versions and paginate in chronological order',
  async ({ feature, expect }) => {
    const { notes, project, orm } = await notesHost(feature, 'Messages');
    const note = await notes.createNote({ project: project.id, title: 'Chat' });
    const pageText = '# Lecture notes\n\n- **Key idea**\n- Next steps\n\n> Remember this';
    const input = {
      noteId: note.id,
      text: pageText,
      captureKey: 'page-autosave-identity',
      requestReply: false
    };
    const first = await notes.postMessage(input);

    expect((await notes.postMessage(input)).id).toBe(first.id);
    const second = await notes.postMessage({ noteId: note.id, text: 'second' });
    const edited = await notes.editMessage({
      messageId: first.id,
      text: 'changed',
      expectedActiveVersionId: first.activeVersionId!
    });

    expect((await notes.postMessage(input)).activeVersionId).toBe(edited.activeVersionId);
    await expect(
      notes.editMessage({
        messageId: first.id,
        text: 'stale writer',
        expectedActiveVersionId: first.activeVersionId!
      })
    ).rejects.toMatchObject(invalid);
    await expect(notes.postMessage({ ...input, text: 'different payload' })).rejects.toMatchObject(
      invalid
    );
    expect(edited.versions.map((v) => v.text)).toStrictEqual([pageText, 'changed']);
    expect(edited.versions[1]?.basedOn).toBe(first.activeVersionId);
    await expect(
      notes.setActiveVersion({ messageId: second.id, versionId: edited.versions[0]!.id })
    ).rejects.toMatchObject(invalid);
    const restored = await notes.setActiveVersion({
      messageId: first.id,
      versionId: first.activeVersionId!
    });

    expect(restored.activeVersionId).toBe(first.activeVersionId);
    expect(
      (await notes.thread({ noteId: note.id, limit: 2 })).items.map((m) => m.id)
    ).toStrictEqual([first.id, second.id]);
    const page = await notes.thread({ noteId: note.id, limit: 1 });

    expect(page.items[0]?.id).toBe(second.id);
    expect(page.next).toBe(second.id);
    expect(
      (await notes.thread({ noteId: note.id, limit: 1, before: page.next! })).items[0]?.id
    ).toBe(first.id);
    expect(await notes.deleteMessage(first.id)).toBe(true);
    await expect(notes.message(first.id)).rejects.toMatchObject({ kind: 'not_found' });
    expect(
      orm.select().from(message_versions).where(eq(message_versions.message_id, first.id)).all()
    ).toHaveLength(0);
  }
);

test.server.stable(
  'explicit attachment snapshots share sources across collections and survive source deletion',
  async ({ feature, expect }) => {
    const { host, notes, project, orm } = await notesHost(feature, 'One');
    const other = await (await host.use(Projects)).createProject({ name: 'Two' });
    const note = await notes.createNote({ project: project.id, title: 'Chat' });
    const { source: a } = attachment(host.context.db.orm, project.id, 'a.txt');
    const { source: b } = attachment(host.context.db.orm, project.id, 'b.txt');
    const { source: foreign } = attachment(host.context.db.orm, other.id, 'foreign.txt');
    const shared = await notes.postMessage({ noteId: note.id, text: 'x', sourceIds: [foreign.id] });

    expect(shared.parts[0]?.sourceId).toBe(foreign.id);
    expect((await notes.thread({ noteId: note.id, limit: 10 })).items).toHaveLength(1);
    const message = await notes.postMessage({ noteId: note.id, text: '', sourceIds: [b.id, a.id] });

    expect(message.parts.map((p) => p.sourceName)).toStrictEqual(['b.txt', 'a.txt']);
    orm.delete(sources).where(eq(sources.id, b.id)).run();
    const edited = await notes.editMessage({ messageId: message.id, text: 'edited' });

    expect(edited.parts.map((p) => [p.sourceId, p.sourceName])).toStrictEqual([
      [null, 'b.txt'],
      [a.id, 'a.txt']
    ]);
    expect((await notes.deleteNote(note.id)).status).toBe('pending');
    await expect(notes.message(message.id)).rejects.toMatchObject({ kind: 'not_found' });
  }
);

test.server.stable(
  'editing and deleting messages update note ordering with a composite cursor',
  async ({ feature, expect }) => {
    const { notes, project, orm } = await notesHost(feature, 'Order');
    const first = await notes.createNote({ project: project.id, title: 'First' });
    const second = await notes.createNote({ project: project.id, title: 'Second' });
    const message = await notes.postMessage({ noteId: first.id, text: 'hello' });
    const touch = (id: NoteId, updatedAt: bigint) =>
      orm.update(noteTable).set({ updated_at: updatedAt }).where(eq(noteTable.id, id)).run();

    touch(first.id, 1n);
    touch(second.id, 2n);
    await notes.editMessage({ messageId: message.id, text: 'new' });
    const page = await notes.notes({ limit: 1 });

    expect(page.items[0]?.id).toBe(first.id);
    expect((await notes.notes({ limit: 1, before: page.next! })).items[0]?.id).toBe(second.id);
    touch(first.id, 1n);
    await notes.deleteMessage(message.id);
    expect((await notes.notes({ limit: 1 })).items[0]?.id).toBe(first.id);
  }
);

test.server.stable(
  'message validation rejects invalid text, incomplete versions, and foreign versions',
  async ({ feature, expect }) => {
    const { notes, project, orm } = await notesHost(feature, 'Validation');
    const note = await notes.createNote({ project: project.id, title: 'Chat' });

    await expect(notes.postMessage({ noteId: note.id, text: '  ' })).rejects.toMatchObject(invalid);
    await expect(
      notes.postMessage({ noteId: note.id, text: '😀'.repeat(100001) })
    ).rejects.toMatchObject(invalid);
    const message = await notes.postMessage({ noteId: note.id, text: '😀'.repeat(100000) });
    const unfinished = orm
      .insert(message_versions)
      .values({
        message_id: message.id,
        number: 2n,
        origin: 'answer',
        status: 'pending',
        text: '',
        created_at: 1n
      })
      .returning()
      .get();

    await expect(
      notes.setActiveVersion({ messageId: message.id, versionId: unfinished.id })
    ).rejects.toMatchObject(invalid);
    expect((await notes.message(message.id)).activeVersionId).toBe(message.activeVersionId);
    await expect(notes.editMessage({ messageId: message.id, text: ' ' })).rejects.toMatchObject(
      invalid
    );
  }
);

test.server.stable(
  'reply request persists its context and rejects another pending request',
  async ({ feature, expect }) => {
    const { host, notes, project, orm } = await notesHost(feature, 'Reply');
    const note = await notes.createNote({ project: project.id, title: 'Chat' });
    const message = await notes.postMessage({ noteId: note.id, text: 'hello' });
    const request = await notes.requestReply({ noteId: note.id });
    const snapshot = await notes.replySnapshot({ requestId: request.requestId });
    const events = orm
      .select()
      .from(workflowEvents)
      .all()
      .filter((event) => event.type === 'NoteGenerationRequested');

    expect(events).toHaveLength(1);
    expect(decodeEvent(events[0]!.payload)).toStrictEqual({
      type: 'NoteGenerationRequested',
      eventId: events[0]!.eventId,
      causationId: null,
      correlationId: request.requestId,
      inputVersion: 1,
      depth: 0,
      ...request,
      operation: 'reply'
    });
    const target = await notes.message(request.messageId);

    expect(target.activeVersionId).toBe(request.versionId);
    expect(target.versions[0]?.status).toBe('pending');
    expect(snapshot.messages[0]).toMatchObject({
      versionId: message.activeVersionId,
      text: 'hello'
    });
    await expect(notes.requestReply({ noteId: note.id })).rejects.toMatchObject(invalid);
    await notes.editMessage({ messageId: message.id, text: 'changed' });
    expect((await notes.replySnapshot({ requestId: request.requestId })).messages[0]?.text).toBe(
      'hello'
    );
    await host.run(
      Effect.flatMap(Notes, (service) =>
        withTestPublication(host.context, service.abandonReply(request).pipe(Effect.asVoid))
      )
    );
    const replacement = await notes.requestReply({ noteId: note.id });

    expect(replacement.requestId).not.toBe(request.requestId);
    expect(
      (await notes.replySnapshot({ requestId: replacement.requestId })).messages[0]?.text
    ).toBe('changed');
    const editedReply = await notes.editMessage({
      messageId: replacement.messageId,
      text: 'Keep this complete edit'
    });
    const afterEdit = await notes.requestReply({ noteId: note.id });

    expect((await notes.message(editedReply.id)).activeVersionId).toBe(editedReply.activeVersionId);
    expect(
      (await notes.replySnapshot({ requestId: afterEdit.requestId })).messages.at(-1)?.text
    ).toBe('Keep this complete edit');
  }
);

test.server.stable(
  'reply snapshots retain historical attachments after reopen and reprocessing',
  async ({ feature, expect }) => {
    const { host, notes, project } = await notesHost(feature, 'History');
    const note = await notes.createNote({ project: project.id, title: 'Chat' });
    const { source, document } = attachment(host.context.db.orm, project.id, 'a.txt', true);
    const message = await notes.postMessage({
      noteId: note.id,
      text: 'hello',
      sourceIds: [source.id]
    });
    const edited = await notes.editMessage({ messageId: message.id, text: 'new' });

    await notes.setActiveVersion({ messageId: message.id, versionId: message.activeVersionId! });
    const request = await notes.requestReply({ noteId: note.id });

    await host.reopen();
    const newer = contentSnapshot(host.context.db.orm, source.id, 2n);

    host.context.db.orm
      .update(source_processing)
      .set({ document_id: newer.id })
      .where(eq(source_processing.source_id, source.id))
      .run();
    const reopened = await host.use(Notes);
    const snapshot = await reopened.replySnapshot({ requestId: request.requestId });

    expect(snapshot.messages[0]?.versionId).toBe(message.activeVersionId);
    expect(snapshot.messages[0]?.attachments[0]).toMatchObject({
      snapshotId: document!.id,
      sourceName: 'a.txt'
    });
    await reopened.setActiveVersion({ messageId: message.id, versionId: edited.activeVersionId! });
    await reopened.setActiveVersion({ messageId: message.id, versionId: message.activeVersionId! });
    expect(await reopened.replySnapshot({ requestId: request.requestId })).toStrictEqual(snapshot);
  }
);

test.server.stable(
  'outbox failure rolls back reply request and pending message',
  async ({ feature, expect }) => {
    const { notes, project, orm } = await notesHost(feature, 'Rollback');
    const note = await notes.createNote({ project: project.id, title: 'Chat' });

    await notes.postMessage({ noteId: note.id, text: 'hello' });
    orm.run(
      sql`CREATE TRIGGER fail_reply_event BEFORE INSERT ON workflow_events BEGIN SELECT RAISE(ABORT, 'event failed'); END`
    );
    await expect(notes.requestReply({ noteId: note.id })).rejects.toBeDefined();
    expect((await notes.thread({ noteId: note.id, limit: 10 })).items).toHaveLength(1);
    expect(orm.select().from(note_reply_requests).all()).toHaveLength(0);
    expect(
      orm
        .select()
        .from(workflowEvents)
        .all()
        .map((event) => event.type)
    ).toStrictEqual(['NoteQuestionRequested', 'NoteSectionTitleRequested']);
  }
);

test.server.stable(
  'reply captures pending attachments and invalidates deleted context',
  async ({ feature, expect }) => {
    const { host, notes, project, orm } = await notesHost(feature, 'Pages');
    const other = await (await host.use(Projects)).createProject({ name: 'Other' });
    const note = await notes.createNote({ project: project.id, title: 'Chat' });
    const { source } = attachment(host.context.db.orm, project.id, 'a.txt');
    const message = await notes.postMessage({
      noteId: note.id,
      text: 'hello',
      sourceIds: [source.id]
    });
    const setProcessing = (values: Partial<typeof source_processing.$inferInsert>) =>
      orm
        .update(source_processing)
        .set(values)
        .where(eq(source_processing.source_id, source.id))
        .run();
    const setProject = (projectId: ProjectId) =>
      orm.update(sources).set({ project_id: projectId }).where(eq(sources.id, source.id)).run();

    orm
      .insert(source_snapshots)
      .values({ source_id: source.id, revision: 1n, bytes: Buffer.from('a') })
      .run();
    orm
      .insert(source_processing)
      .values({ source_id: source.id, revision: 1n, request_id: 'one' })
      .run();
    const request = await notes.requestReply({ noteId: note.id });
    const pending = await notes.replySnapshot({ requestId: request.requestId });

    expect(pending.pendingAttachments?.map((item) => item.sourceId)).toStrictEqual([source.id]);
    setProcessing({
      document_id: contentSnapshot(host.context.db.orm, source.id, 1n).id,
      published_request_id: 'one'
    });
    // Collection reassignment is permitted; keep the captured input unchanged for readiness.
    setProject(other.id);
    setProject(project.id);
    expect(await notes.replyReadiness({ requestId: request.requestId })).toHaveLength(0);
    setProcessing({ request_id: 'replacement', revision: 2n });
    await expect(notes.replySnapshot({ requestId: request.requestId })).rejects.toMatchObject(
      invalid
    );
    await notes.deleteMessage(message.id);
    await expect(notes.replySnapshot({ requestId: request.requestId })).rejects.toMatchObject({
      kind: 'not_found'
    });
  }
);

test.server.stable(
  'reply and title context keep every active message and reject excess total text',
  async ({ feature, expect }) => {
    const { notes, project } = await notesHost(feature, 'Bounded');
    const fill = async (noteId: NoteId, texts: readonly string[]) => {
      for (const text of texts) await notes.postMessage({ noteId, text });
    };
    const numbered = (count: number) => Array.from({ length: count }, (_, i) => `message ${i}`);
    const large = ['0', '1', '2'].map((digit) => digit.repeat(80000));
    const replied = await notes.createNote({ project: project.id, title: 'History' });

    await fill(replied.id, numbered(60));
    const reply = await notes.replySnapshot({
      requestId: (await notes.requestReply({ noteId: replied.id })).requestId
    });

    expect(reply.messages.map((m) => m.text)).toStrictEqual(numbered(60));
    const titled = await notes.createUntitledNote({ project: project.id });

    await fill(titled.id, numbered(51));
    const title = await notes.titleSnapshot({
      requestId: (await notes.requestTitle({ noteId: titled.id })).requestId
    });

    expect(title.messages.map((m) => m.text)).toStrictEqual(numbered(51));
    const largeReply = await notes.createNote({ project: project.id, title: 'Large' });

    await fill(largeReply.id, large);
    await expect(notes.requestReply({ noteId: largeReply.id })).rejects.toMatchObject({
      kind: 'not_enough'
    });
    const largeTitle = await notes.createUntitledNote({ project: project.id });

    await fill(largeTitle.id, large);
    await expect(notes.requestTitle({ noteId: largeTitle.id })).rejects.toMatchObject({
      kind: 'not_enough'
    });
  }
);

test.server.stable(
  'untitled notes capture title requests and reject stale context',
  async ({ feature, expect }) => {
    const { host, notes, project } = await notesHost(feature, 'Title');
    const note = await notes.createUntitledNote({ project: project.id });

    expect(note).toMatchObject({ titleSource: 'provisional', title: 'New note' });
    await (
      await host.use(Settings)
    ).saveAppSettings({
      language: 2,
      appearance: 2,
      zoomPercent: 100,
      onboarded: false
    });
    expect((await notes.createUntitledNote({ project: project.id })).title).toBe('Nuova nota');
    const message = await notes.postMessage({ noteId: note.id, text: 'Study cells' });
    const request = await notes.requestTitle({ noteId: note.id });
    const snapshot = await notes.titleSnapshot({ requestId: request.requestId });

    expect(snapshot.messages[0]).toMatchObject({
      versionId: message.activeVersionId,
      text: 'Study cells'
    });
    await notes.editMessage({ messageId: message.id, text: 'Study plants' });
    await expect(notes.titleSnapshot({ requestId: request.requestId })).rejects.toMatchObject(
      invalid
    );
  }
);

test.server.stable(
  'titles do not require ready attachment content snapshots',
  async ({ feature, expect }) => {
    const host = await feature(
      Layer.mergeAll(Projects.layer, Notes.layer, Settings.layer, Sources.layer)
    );
    const project = await (await host.use(Projects)).createProject({ name: 'Title limits' });
    const notes = await host.use(Notes);
    const sources = await host.use(Sources);
    const source = await sources.createSource({
      name: 'notes.txt',
      bytes: new TextEncoder().encode('not indexed'),
      projectId: project.id
    });

    expect((await sources.sourceProcessing(source.id)).documentId).toBeNull();
    const note = await notes.createUntitledNote({ project: project.id });

    await notes.postMessage({
      noteId: note.id,
      text: 'Study this attachment',
      sourceIds: [source.id]
    });
    const pending = await notes.requestTitle({ noteId: note.id });

    expect((await notes.titleSnapshot({ requestId: pending.requestId })).messages).toHaveLength(1);
  }
);

test.server.stable(
  'attachment threads are isolated, owned and paginated',
  async ({ feature, expect }) => {
    const { host, notes, project, orm } = await notesHost(feature, 'Threads');
    const note = await notes.createNote({ project: project.id, title: 'Chat' });
    const other = await notes.createNote({ project: project.id, title: 'Other' });
    const { source } = attachment(host.context.db.orm, project.id, 'a.txt', true);
    const root = await notes.postMessage({ noteId: note.id, text: 'root', sourceIds: [source.id] });
    const part = root.parts[0]!.id;
    const complete = (versionId: (typeof message_versions.$inferSelect)['id'], text: string) =>
      orm
        .update(message_versions)
        .set({ status: 'complete', text })
        .where(eq(message_versions.id, versionId))
        .run();
    const snapshotTexts = async (requestId: string) =>
      (await notes.replySnapshot({ requestId })).messages.map((m) => m.text);

    await expect(
      notes.postMessage({ noteId: other.id, text: 'bad', threadRoot: part })
    ).rejects.toMatchObject(invalid);
    const one = await notes.postMessage({ noteId: note.id, text: 'one', threadRoot: part });
    const two = await notes.postMessage({ noteId: note.id, text: 'two', threadRoot: part });

    expect(
      (await notes.thread({ noteId: note.id, limit: 10 })).items.map((m) => m.id)
    ).toStrictEqual([root.id]);
    const page = await notes.thread({ noteId: note.id, threadRoot: part, limit: 1 });

    expect(page.items[0]?.id).toBe(two.id);
    expect(
      (await notes.thread({ noteId: note.id, threadRoot: part, limit: 1, before: page.next! }))
        .items[0]?.id
    ).toBe(one.id);
    const request = await notes.requestReply({ noteId: note.id, threadRoot: part });

    expect(await notes.message(request.messageId)).toMatchObject({
      threadRoot: part,
      replyTo: two.id
    });
    const snapshot = await notes.replySnapshot({ requestId: request.requestId });

    expect(snapshot.messages.map((m) => m.text)).toStrictEqual(['root', 'one', 'two']);
    expect(snapshot.messages[0]?.attachments[0]?.partId).toBe(part);
    complete(request.versionId, 'answer');
    const reanswer = await notes.reanswer({ messageId: request.messageId });

    expect(await snapshotTexts(reanswer.requestId)).toStrictEqual(['root', 'one', 'two']);
    expect((await notes.message(reanswer.messageId)).threadRoot).toBe(part);
    complete(reanswer.versionId, 'another answer');
    const rewrite = await notes.rewriteMessage({
      messageId: reanswer.messageId,
      origin: 'improve'
    });

    expect(await snapshotTexts(rewrite.requestId)).toStrictEqual([
      'root',
      'one',
      'two',
      'another answer'
    ]);
  }
);

test.server.stable(
  'posting a message can request a reply explicitly or by assistant mention',
  async ({ feature, expect }) => {
    const { notes, project } = await notesHost(feature, 'Mention');
    const note = await notes.createNote({ project: project.id, title: 'Chat' });
    const posted = await notes.postMessage({
      noteId: note.id,
      text: 'Please help',
      requestReply: true
    });
    const items = (await notes.thread({ noteId: note.id, limit: 10 })).items;

    expect(items).toHaveLength(2);
    expect(items[1]?.replyTo).toBe(posted.id);
    const second = await notes.createNote({ project: project.id, title: 'Mention' });
    const mention = await notes.postMessage({ noteId: second.id, text: 'Hello @study!' });

    expect((await notes.thread({ noteId: second.id, limit: 10 })).items[1]?.replyTo).toBe(
      mention.id
    );

    for (const [text, replies] of [
      ['@STUDY', true],
      ['Hello @study, help?', true],
      ['@study123', false],
      ['@study_notes', false],
      ['@studying', false],
      ['@studyé', false],
      ['@study中文', false],
      ['@studý', false],
      ['mail@study', false]
    ] as const) {
      const target = await notes.createNote({ title: 'Mention boundary' });

      await notes.postMessage({ noteId: target.id, text });
      expect((await notes.thread({ noteId: target.id, limit: 10 })).items, text).toHaveLength(
        replies ? 2 : 1
      );
    }
  }
);

test.server.stable(
  'note source links survive raw message deletion while authored documents keep independent project lifetime',
  async ({ feature, expect }) => {
    const host = await feature(
      Layer.mergeAll(Projects.layer, Notes.layer, Sources.layer, Pages.layer)
    );
    const { orm } = host.context.db;
    const notes = await host.use(Notes);
    const sources = await host.use(Sources);
    const documents = await host.use(Pages);
    const project = await (
      await host.use(Projects)
    ).createProject({
      name: 'Independent lifetime'
    });
    const note = await notes.createNote({ title: 'Raw note', project: project.id });
    const source = await sources.createSource({
      name: 'note.txt',
      bytes: new TextEncoder().encode('Original bytes'),
      projectId: project.id
    });
    const message = await notes.postMessage({
      noteId: note.id,
      text: 'Raw note',
      sourceIds: [source.id],
      requestReply: false
    });
    const linked = async () => (await sources.noteSources({ noteId: note.id, limit: 100 }))[0].id;

    expect(await linked()).toBe(source.id);
    const authored = await documents.create({
      createKey: 'independent-note-document',
      title: 'Authored output',
      document: deletionDocument('Authored body'),
      inputs: [],
      citations: [],
      noteId: note.id
    });

    expect(authored.projectIds).toStrictEqual([project.id]);
    await notes.deleteMessage(message.id);
    expect(await linked()).toBe(source.id);
    await notes.deleteNote(note.id);
    const page = await documents.page({ id: authored.id });

    expect(page.version!.document.blocks[0].text).toBe('Authored body');
    expect(page.projectIds).toStrictEqual([project.id]);
    expect(
      (await documents.pages({ projectId: project.id, limit: 100, archived: false })).items[0].id
    ).toBe(authored.id);
    expect((await sources.source(source.id)).name).toBe('note.txt');
    expect(orm.get(sql`SELECT count(*) n FROM note_sources`)?.n).toBe(0n);
    expect(orm.get(sql`SELECT count(*) n FROM messages`)?.n).toBe(0n);
    expect(orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable(
  'deletes an exact note version, preserves other items, and protects the final version',
  async ({ feature, expect }) => {
    const notes = await (await feature(Notes.layer)).use(Notes);
    const note = await notes.createNote({ title: 'Version deletion' });
    const post = (text: string) =>
      notes.postMessage({ noteId: note.id, text, requestReply: false });
    const original = await post('Original');
    const other = await post('Other item');
    const edited = await notes.editMessage({ messageId: original.id, text: 'Second' });
    const latest = await notes.editMessage({ messageId: original.id, text: 'Third' });

    await expect(
      notes.deleteMessageVersion({ messageId: other.id, versionId: edited.activeVersionId! })
    ).rejects.toMatchObject(invalid);
    const remaining = await notes.deleteMessageVersion({
      messageId: original.id,
      versionId: edited.activeVersionId!
    });

    expect(remaining.versions.map((version) => version.text)).toEqual(['Original', 'Third']);
    expect(remaining.activeVersionId).toBe(latest.activeVersionId);
    expect(remaining.versions[1]?.basedOn).toBeNull();
    const fallback = await notes.deleteMessageVersion({
      messageId: original.id,
      versionId: latest.activeVersionId!
    });

    expect(fallback.activeVersionId).toBe(original.activeVersionId);
    await expect(
      notes.deleteMessageVersion({ messageId: original.id, versionId: original.activeVersionId! })
    ).rejects.toMatchObject(invalid);
    expect((await notes.message(other.id)).versions[0]?.text).toBe('Other item');
    expect(await notes.deleteMessage(original.id)).toBe(true);
    expect(
      (await notes.thread({ noteId: note.id, limit: 100 })).items.map((message) => message.id)
    ).toEqual([other.id]);
  }
);
