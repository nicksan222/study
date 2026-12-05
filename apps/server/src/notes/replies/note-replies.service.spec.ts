import { expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../../test/testing/create-test-app.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { eq, workflowEvents } from '../../core/database/index.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import { NotesService } from '../notes.service.ts';
import { NoteRepliesService } from './note-replies.service.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

test('reanswer replaces unfinished work on the same assistant message', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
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
  expect(notes.publishReply({ requestId: next.requestId, text: 'The cell.', citations: [] })).toBe(
    next.versionId
  );
});

test('schedules automatic conversion and preserves an edit made before publication', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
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

test('Ask replays the original question and publishes exactly one answer', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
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
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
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
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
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
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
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
