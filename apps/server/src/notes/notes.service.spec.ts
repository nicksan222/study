import {
  createBlock,
  noteIdSchema,
  notebookBodyCaptureKey,
  projectIdSchema
} from '@study/contracts';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import {
  eq,
  note_deletion_correlations,
  note_run_contexts,
  notes as noteRows,
  workflowEvents,
  sql
} from '../core/database/index.ts';
import { OutboxDispatcher } from '../core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { NoteDeletionService } from './note-deletion.service.ts';
import { NoteRepliesService } from './note-replies.service.ts';
import { NotesService } from './notes.service.ts';

const apps: TestApp[] = [];

async function open() {
  const clock = new TestClock(1_000_000);
  const app = await createTestApp({ clock });

  apps.push(app);

  return {
    app,
    clock,
    notes: app.get(NotesService),
    database: app.get(DatabaseService),
    projects: app.get(ProjectsService),
    pages: app.get(PagesService)
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

describe('NotesService', () => {
  test('reanswer replaces unfinished work on the same assistant message', async () => {
    const { notes } = await open();
    const chat = notes.newAssistantNote({ key: 'cells' });
    const first = notes.ask({
      noteId: chat.id,
      intentKey: 'cells',
      expectedSelectionRevision: 0n,
      text: 'What divides?'
    });
    const next = notes.reanswer({ messageId: first.messageId });

    expect(next.messageId).toBe(first.messageId);
    expect(next.versionId).not.toBe(first.versionId);
    expect(() =>
      notes.publishReply({ requestId: first.requestId, text: 'Too late', citations: [] })
    ).toThrow(missing);
    expect(notes.replySnapshot(next).messages).toMatchObject([{ messageId: first.userMessageId }]);
    expect(
      notes.publishReply({ requestId: next.requestId, text: 'The cell.', citations: [] })
    ).toBe(next.versionId);
  });

  test('schedules automatic conversion and preserves an edit made before publication', async () => {
    const { app, notes } = await open();
    const settings = app.get(SettingsService);

    settings.saveWorkspacePreferences({
      ...settings.workspacePreferences(),
      textConversionMode: 'automatic'
    });
    const note = notes.create({ title: 'Cell biology' });
    const message = notes.postMessage({
      noteId: note.id,
      text: 'Cells divide.\nRibosomes build proteins.',
      requestReply: false
    });
    const version = message.activeVersionId!;
    const receipt = notes.convertMessage({
      messageId: message.id,
      expectedActiveVersionId: version,
      strategyId: 'chatgpt'
    });

    expect(notes.message({ id: message.id })).toMatchObject({
      activeVersionId: version,
      versions: [
        expect.objectContaining({ origin: 'typed', status: 'complete' }),
        expect.objectContaining({ id: receipt.versionId, origin: 'convert', status: 'pending' })
      ]
    });
    const edited = notes.editMessage({ messageId: message.id, text: 'Keep my own note.' });

    expect(
      notes.publishReply({
        requestId: receipt.requestId,
        text: 'Cells divide. Ribosomes build proteins.',
        citations: []
      })
    ).toBe(receipt.versionId);
    expect(notes.message({ id: message.id }).activeVersionId).toBe(edited.activeVersionId);
  });

  test('creates, renames, filters by collection and pages by recency', async () => {
    const { notes, projects, clock } = await open();
    const physics = projects.create({ name: 'Physics' });
    const first = notes.create({ title: ' First ' });

    clock.adjust(1000);
    const second = notes.create({ title: 'Second', project: physics.id });

    expect(first.title).toBe('First');
    expect(second.projectIds).toStrictEqual([physics.id]);
    expect(() => notes.create({ title: ' ' })).toThrow(invalid);
    expect(() => notes.create({ title: 'x'.repeat(201) })).toThrow(invalid);
    expect(() => notes.create({ title: 'x', project: projectIdSchema.parse(999n) })).toThrow(
      missing
    );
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
    const { notes } = await open();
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

  test('messages post, edit, switch versions and delete within their note', async () => {
    const { notes } = await open();
    const note = notes.create({ title: 'Thread' });
    const posted = notes.postMessage({ noteId: note.id, text: ' Hello ', requestReply: false });

    expect(posted.versions.map((version) => version.text)).toStrictEqual(['Hello']);
    expect(() => notes.postMessage({ noteId: note.id, text: ' ' })).toThrow(invalid);
    expect(() => notes.postMessage({ noteId: noteIdSchema.parse(999n), text: 'x' })).toThrow(
      missing
    );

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

  test('capture keys replay the same note and reject conflicting or reserved captures', async () => {
    const { notes } = await open();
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
    const { notes } = await open();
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

  test('the notebook body falls back to typed text and saves with optimistic versions', async () => {
    const { notes } = await open();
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
    expect(() =>
      notes.saveBody({ noteId: note.id, text: 'Stale', expectedVersionId: null })
    ).toThrow(invalid);

    const next = notes.saveBody({
      noteId: note.id,
      text: 'Again',
      expectedVersionId: saved.versionId
    });

    expect(notes.body({ noteId: note.id })).toStrictEqual(next);
  });

  test('selection updates require the current revision', async () => {
    const { notes } = await open();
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

  test('deletion removes the note at once, retains its correlations and settles by attempt', async () => {
    const { app, notes, database } = await open();
    const note = notes.create({ title: 'Doomed' });
    const kept = notes.create({ title: 'Kept' });

    const message = notes.postMessage({ noteId: note.id, text: 'Secret', requestReply: false });

    database.transaction([], (tx) =>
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

    const receipt = notes.delete({ id: note.id });

    expect(receipt).toMatchObject({ noteId: note.id, status: 'pending', attempt: 1 });
    expect(notes.delete({ id: note.id })).toStrictEqual(receipt);
    expect(() => notes.get({ id: note.id })).toThrow(missing);
    expect(notes.get({ id: kept.id }).id).toBe(kept.id);
    expect(() => notes.delete({ id: noteIdSchema.parse(999n) })).toThrow(missing);
    expect(
      database.read((tx) =>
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
    expect(database.read((tx) => tx.orm.all(sql`SELECT * FROM note_run_contexts`))).toStrictEqual(
      []
    );
    expect(
      database.read((tx) => tx.orm.select().from(noteRows).where(eq(noteRows.id, note.id)).all())
    ).toStrictEqual([]);

    const failed = app
      .get(NoteDeletionService)
      .failNoteDeletion({ noteId: note.id, attempt: 1, errorKind: 'transient' });

    expect(failed).toMatchObject({ status: 'failed', errorKind: 'transient' });
    const retried = notes.retryNoteDeletion({ id: note.id });

    expect(retried).toMatchObject({ status: 'pending', attempt: 2, errorKind: null });
    expect(
      app.get(NoteDeletionService).finishNoteDeletion({ noteId: note.id, attempt: 1 })
    ).toStrictEqual(retried);

    await app.get(OutboxDispatcher).dispatch();
    const control = app.get(WorkflowControlService);
    const runs = await control.list({ workflow: 'notes.deletion' });

    expect(runs).toHaveLength(2);
    await Promise.all(runs.map((run) => control.result(run.id)));
    expect(notes.noteDeletion({ id: note.id })).toMatchObject({
      status: 'completed',
      attempt: 2,
      completedAt: expect.any(BigInt)
    });
    expect(notes.retryNoteDeletion({ id: note.id }).attempt).toBe(2);
    expect(() => notes.noteDeletion({ id: kept.id })).toThrow(missing);
  });

  test('merges notebooks once per intent and archives the originals', async () => {
    const { notes, pages } = await open();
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

    for (const note of [first, second])
      expect(notes.get({ id: note.id }).archivedAt).not.toBeNull();

    expect((await notes.mergeNotes(input)).id).toBe(merged.id);
    await expect(
      notes.mergeNotes({ ...input, noteIds: [second.id, first.id, merged.id] })
    ).rejects.toThrow(invalid);
  });
});

test('Ask replays the original question and publishes exactly one answer', async () => {
  const { notes } = await open();
  const note = notes.create({ title: 'Cell biology' });
  const input = {
    noteId: note.id,
    expectedSelectionRevision: 0n,
    text: 'What divides during mitosis?',
    intentKey: 'mitosis'
  };
  const ask = notes.ask(input);

  expect(notes.ask(input)).toStrictEqual(ask);
  expect(() => notes.ask({ ...input, text: 'Different question' })).toThrow(invalid);
  expect(notes.replySnapshot(ask).messages.at(-1)?.versionId).toBe(ask.userVersionId);
  const answer = { requestId: ask.requestId, text: 'The nucleus divides.', citations: [] };

  expect(notes.publishReply(answer)).toBe(ask.versionId);
  expect(notes.publishReply(answer)).toBe(ask.versionId);
  expect(() => notes.publishReply({ ...answer, text: 'Another answer' })).toThrow(invalid);
  const revised = notes.reanswer({ messageId: ask.messageId });

  expect(revised.messageId).toBe(ask.messageId);
  expect(notes.requireReplySnapshot(revised).messages.at(-1)?.versionId).toBe(ask.userVersionId);
  notes.publishReply({ requestId: revised.requestId, text: 'The nucleus.', citations: [] });
  expect(notes.thread({ noteId: note.id, limit: 10 }).items).toHaveLength(2);
  const large = notes.create({ title: 'Long history' });

  notes.postMessage({
    noteId: large.id,
    text: 'x'.repeat(100_000),
    format: 'document',
    requestReply: false
  });
  notes.postMessage({
    noteId: large.id,
    text: 'y'.repeat(100_000),
    format: 'document',
    requestReply: false
  });
  expect(() => notes.ask({ ...input, noteId: large.id })).toThrow(
    expect.objectContaining({ kind: 'not_enough' })
  );
  expect(notes.thread({ noteId: large.id, limit: 10 }).items).toHaveLength(2);
});

test('question answers keep the original selected and fence reclassification and superseded rewrites', async () => {
  const { notes } = await open();
  const note = notes.create({ title: 'Cell cycle' });
  const question = notes.postMessage({
    noteId: note.id,
    text: 'What is mitosis?',
    requestReply: false
  });
  const target = { messageId: question.id, expectedActiveVersionId: question.activeVersionId! };
  const marked = notes.setMessageKind({ ...target, kind: 'question' });

  expect(marked.activeVersionId).toBe(target.expectedActiveVersionId);
  const request = notes.answerQuestion(target);

  expect(marked.question?.answerRequestId).toBe(request.requestId);
  notes.setMessageKind({ ...target, kind: 'note' });
  expect(() =>
    notes.publishReply({ requestId: request.requestId, text: 'Division', citations: [] })
  ).toThrow(invalid);
  notes.setMessageKind({ ...target, kind: 'question' });
  notes.publishReply({ requestId: request.requestId, text: 'Division', citations: [] });
  expect(notes.message({ id: question.id }).versions.at(-1)?.text).toContain('What is mitosis?');
  const first = notes.rewriteMessage({ messageId: question.id, origin: 'improve' });
  const next = notes.rewriteMessage({ messageId: question.id, origin: 'summarize' });

  expect(() =>
    notes.publishReply({ requestId: first.requestId, text: 'Stale', citations: [] })
  ).toThrow();
  expect(
    notes.publishReply({ requestId: next.requestId, text: 'Nuclear division', citations: [] })
  ).toBe(next.versionId);
});

test('automatically converts a multiline note and retries its failed conversion on the same receipt', async () => {
  const { notes, app } = await open();
  const settings = app.get(SettingsService);

  settings.saveWorkspacePreferences({
    ...settings.workspacePreferences(),
    textConversionMode: 'automatic'
  });
  const note = notes.create({ title: 'Lecture' });
  const posted = notes.postMessage({
    noteId: note.id,
    text: 'Cell cycle\nMitosis',
    requestReply: false
  });
  const version = posted.versions.find((v) => v.origin === 'convert');

  expect(version?.status).toBe('pending');
  const input = {
    messageId: posted.id,
    expectedActiveVersionId: posted.activeVersionId!,
    strategyId: 'chatgpt'
  };
  const receipt = notes.convertMessage(input);

  expect(receipt.versionId).toBe(version?.id);
  const event = app
    .get(DatabaseService)
    .read((tx) =>
      tx.orm
        .select()
        .from(workflowEvents)
        .where(eq(workflowEvents.correlationId, receipt.requestId))
        .get()!
    );

  expect(notes.requireReplySnapshot(receipt, event.eventId).versionId).toBe(receipt.versionId);
  expect(
    app
      .get(DatabaseService)
      .transaction(['notes'], (tx) => app.get(NoteRepliesService).failConversion(tx, receipt))
  ).toBe(true);
  expect(notes.convertMessage(input)).toStrictEqual(receipt);
  expect(() => notes.requireReplySnapshot(receipt, event.eventId)).toThrow(
    expect.objectContaining({ kind: 'cancelled' })
  );
  notes.publishReply({ requestId: receipt.requestId, text: 'Cell cycle: mitosis.', citations: [] });
  expect(notes.message({ id: posted.id }).activeVersionId).toBe(version?.id);
});

test('requestReply reuses its intent and anchors the assistant turn to the saved user message', async () => {
  const { notes } = await open();
  const note = notes.create({ title: 'Cell biology' });
  const question = notes.postMessage({
    noteId: note.id,
    text: 'Which organelle stores DNA?',
    requestReply: false
  });
  const intent = { noteId: note.id, intentKey: 'answer-organelle' };
  const receipt = notes.requestReply(intent);

  expect(notes.requestReply(intent)).toStrictEqual(receipt);
  expect(notes.message({ id: receipt.messageId }).replyTo).toBe(question.id);
  expect(notes.requireReplySnapshot(receipt).messages.at(-1)?.versionId).toBe(
    question.activeVersionId
  );
  expect(() => notes.requestReply({ ...intent, instruction: 'Different work' })).toThrow(invalid);
  expect(
    notes.publishReply({ requestId: receipt.requestId, text: 'The nucleus.', citations: [] })
  ).toBe(receipt.versionId);
  expect(notes.requestReply(intent)).toStrictEqual(receipt);
});
