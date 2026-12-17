import { createTestApp, TestClock } from '@study/server/testing';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { workflowEvents } from '#core/database/index';

import { SettingsService } from '../../settings/settings.service.ts';
import { NotesService } from '../notes.service.ts';
import { NoteRepliesService } from './note-replies.service.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const missing = expect.objectContaining({ kind: 'not_found' });

test('reanswer replaces unfinished work on the same assistant message', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const chat = await notes.newAssistantNote({ key: 'cells' });
  const first = await notes.ask({
    noteId: chat.id,
    intentKey: 'cells',
    expectedSelectionRevision: 0n,
    text: 'What divides?'
  });
  const next = await notes.reanswer({ messageId: first.messageId });

  expect(next.messageId).toBe(first.messageId);
  expect(next.versionId).not.toBe(first.versionId);
  await expect(
    notes.publishReply({ requestId: first.requestId, text: 'Too late', citations: [] })
  ).rejects.toThrow(missing);
  expect((await notes.replySnapshot(next)).messages).toMatchObject([
    { messageId: first.userMessageId }
  ]);
  expect(
    await notes.publishReply({ requestId: next.requestId, text: 'The cell.', citations: [] })
  ).toBe(next.versionId);
});

test('schedules automatic conversion and preserves an edit made before publication', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const settings = app.get(SettingsService);

  await settings.saveWorkspacePreferences({
    ...(await settings.workspacePreferences()),
    textConversionMode: 'automatic'
  });
  const note = await notes.create({ title: 'Cell biology' });
  const message = await notes.postMessage({
    noteId: note.id,
    text: 'Cells divide.\nRibosomes build proteins.',
    requestReply: false
  });
  const version = message.activeVersionId!;
  const receipt = await notes.convertMessage({
    messageId: message.id,
    expectedActiveVersionId: version,
    strategyId: 'chatgpt'
  });

  expect(await notes.message({ id: message.id })).toMatchObject({
    activeVersionId: version,
    versions: [
      expect.objectContaining({ origin: 'typed', status: 'complete' }),
      expect.objectContaining({ id: receipt.versionId, origin: 'convert', status: 'pending' })
    ]
  });
  const edited = await notes.editMessage({ messageId: message.id, text: 'Keep my own note.' });

  expect(
    await notes.publishReply({
      requestId: receipt.requestId,
      text: 'Cells divide. Ribosomes build proteins.',
      citations: []
    })
  ).toBe(receipt.versionId);
  expect((await notes.message({ id: message.id })).activeVersionId).toBe(edited.activeVersionId);
});

test('Ask replays the original question and publishes exactly one answer', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = await notes.create({ title: 'Cell biology' });
  const input = {
    noteId: note.id,
    expectedSelectionRevision: 0n,
    text: 'What divides during mitosis?',
    intentKey: 'mitosis'
  };
  const ask = await notes.ask(input);

  expect(await notes.ask(input)).toStrictEqual(ask);
  await expect(notes.ask({ ...input, text: 'Different question' })).rejects.toThrow(invalid);
  expect((await notes.replySnapshot(ask)).messages.at(-1)?.versionId).toBe(ask.userVersionId);
  const answer = { requestId: ask.requestId, text: 'The nucleus divides.', citations: [] };

  expect(await notes.publishReply(answer)).toBe(ask.versionId);
  expect(await notes.publishReply(answer)).toBe(ask.versionId);
  await expect(notes.publishReply({ ...answer, text: 'Another answer' })).rejects.toThrow(invalid);
  const revised = await notes.reanswer({ messageId: ask.messageId });

  expect(revised.messageId).toBe(ask.messageId);
  expect((await notes.requireReplySnapshot(revised)).messages.at(-1)?.versionId).toBe(
    ask.userVersionId
  );
  await notes.publishReply({ requestId: revised.requestId, text: 'The nucleus.', citations: [] });
  expect((await notes.thread({ noteId: note.id, limit: 10 })).items).toHaveLength(2);
  const large = await notes.create({ title: 'Long history' });

  await notes.postMessage({
    noteId: large.id,
    text: 'x'.repeat(100_000),
    format: 'document',
    requestReply: false
  });
  await notes.postMessage({
    noteId: large.id,
    text: 'y'.repeat(100_000),
    format: 'document',
    requestReply: false
  });
  await expect(notes.ask({ ...input, noteId: large.id })).rejects.toThrow(
    expect.objectContaining({ kind: 'not_enough' })
  );
  expect((await notes.thread({ noteId: large.id, limit: 10 })).items).toHaveLength(2);
});

test('question answers keep the original selected and fence reclassification and superseded rewrites', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = await notes.create({ title: 'Cell cycle' });
  const question = await notes.postMessage({
    noteId: note.id,
    text: 'What is mitosis?',
    requestReply: false
  });
  const target = { messageId: question.id, expectedActiveVersionId: question.activeVersionId! };
  const marked = await notes.setMessageKind({ ...target, kind: 'question' });

  expect(marked.activeVersionId).toBe(target.expectedActiveVersionId);
  const request = await notes.answerQuestion(target);

  expect(marked.question?.answerRequestId).toBe(request.requestId);
  await notes.setMessageKind({ ...target, kind: 'note' });
  await expect(
    notes.publishReply({ requestId: request.requestId, text: 'Division', citations: [] })
  ).rejects.toThrow(invalid);
  await notes.setMessageKind({ ...target, kind: 'question' });
  await notes.publishReply({ requestId: request.requestId, text: 'Division', citations: [] });
  expect((await notes.message({ id: question.id })).versions.at(-1)?.text).toContain(
    'What is mitosis?'
  );
  const first = await notes.rewriteMessage({ messageId: question.id, origin: 'improve' });
  const next = await notes.rewriteMessage({ messageId: question.id, origin: 'summarize' });

  await expect(
    notes.publishReply({ requestId: first.requestId, text: 'Stale', citations: [] })
  ).rejects.toThrow();
  expect(
    await notes.publishReply({ requestId: next.requestId, text: 'Nuclear division', citations: [] })
  ).toBe(next.versionId);
});

test('automatically converts a multiline note and retries its failed conversion on the same receipt', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const settings = app.get(SettingsService);

  await settings.saveWorkspacePreferences({
    ...(await settings.workspacePreferences()),
    textConversionMode: 'automatic'
  });
  const note = await notes.create({ title: 'Lecture' });
  const posted = await notes.postMessage({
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
  const receipt = await notes.convertMessage(input);

  expect(receipt.versionId).toBe(version?.id);
  const event = await app
    .get(DatabaseService)
    .read(
      async (tx) =>
        (await tx
          .select()
          .from(workflowEvents)
          .where(eq(workflowEvents.correlationId, receipt.requestId))
          .get())!
    );

  expect((await notes.requireReplySnapshot(receipt, event.eventId)).versionId).toBe(
    receipt.versionId
  );
  expect(
    await app
      .get(DatabaseService)
      .transaction(['notes'], (tx) => app.get(NoteRepliesService).failConversion(tx, receipt))
  ).toBe(true);
  expect(await notes.convertMessage(input)).toStrictEqual(receipt);
  await expect(notes.requireReplySnapshot(receipt, event.eventId)).rejects.toThrow(
    expect.objectContaining({ kind: 'cancelled' })
  );
  await notes.publishReply({
    requestId: receipt.requestId,
    text: 'Cell cycle: mitosis.',
    citations: []
  });
  expect((await notes.message({ id: posted.id })).activeVersionId).toBe(version?.id);
});

test('requestReply reuses its intent and anchors the assistant turn to the saved user message', async () => {
  await using app = await createTestApp({ clock: new TestClock(1_000_000) });
  const notes = app.get(NotesService);
  const note = await notes.create({ title: 'Cell biology' });
  const question = await notes.postMessage({
    noteId: note.id,
    text: 'Which organelle stores DNA?',
    requestReply: false
  });
  const intent = { noteId: note.id, intentKey: 'answer-organelle' };
  const receipt = await notes.requestReply(intent);

  expect(await notes.requestReply(intent)).toStrictEqual(receipt);
  expect((await notes.message({ id: receipt.messageId })).replyTo).toBe(question.id);
  expect((await notes.requireReplySnapshot(receipt)).messages.at(-1)?.versionId).toBe(
    question.activeVersionId
  );
  await expect(notes.requestReply({ ...intent, instruction: 'Different work' })).rejects.toThrow(
    invalid
  );
  expect(
    await notes.publishReply({ requestId: receipt.requestId, text: 'The nucleus.', citations: [] })
  ).toBe(receipt.versionId);
  expect(await notes.requestReply(intent)).toStrictEqual(receipt);
});
