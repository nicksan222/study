import { pageIdSchema, StudyError } from '@study/contracts';
import type { ChatMessage, NoteId, ReplySnapshot } from '@study/contracts';
import { createAiMock } from '@study/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { AGENT_INVOCATIONS } from '../core/ai/agent-invocations.tokens.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { OutboxDispatcher } from '../core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { AssistantCompactionAgent } from './agents/assistant-compaction.agent.ts';
import { AssistantAgent } from './agents/assistant.agent.ts';
import { NoteAssistantAgent } from './agents/note-assistant.agent.ts';
import { AssistantRepliesService } from './assistant-replies.service.ts';
import { NotesRepository } from './notes.repository.ts';
import { NotesService } from './notes.service.ts';
import { modelInput } from './support/assistant-json.ts';

const apps: TestApp[] = [];

async function open() {
  const ai = createAiMock();
  const app = await createTestApp({
    clock: new TestClock(1_000_000),
    overrides: [{ provide: AGENT_INVOCATIONS, useValue: ai.runtime }]
  });

  apps.push(app);

  const notes = app.get(NotesService);
  const database = app.get(DatabaseService);
  const repository = app.get(NotesRepository);

  return {
    app,
    ai,
    notes,
    replies: app.get(AssistantRepliesService),
    ask(noteId: NoteId, text: string) {
      return notes.postMessage({ noteId, text, requestReply: false });
    },
    answer(noteId: NoteId, text: string): ChatMessage {
      return database.transaction(['notes'], (tx) => {
        const id = repository.insertMessage(tx, {
          note_id: noteId,
          role: 'assistant',
          capture_key: null,
          format: 'text',
          thread_root: null,
          created_at: 1000n
        });

        repository.insertSelectedVersion(tx, {
          message_id: id,
          number: 1n,
          origin: 'answer',
          status: 'complete',
          text,
          created_at: 1000n
        });

        return repository.message(tx, id)!;
      });
    }
  };
}

function snapshot(noteId: NoteId, turns: readonly ChatMessage[]): ReplySnapshot {
  const last = turns.at(-1)!;

  return {
    requestId: crypto.randomUUID(),
    noteId,
    messageId: last.id,
    versionId: last.activeVersionId!,
    contextRevision: 0n,
    messages: turns.map((turn) => ({
      messageId: turn.id,
      versionId: turn.activeVersionId!,
      role: turn.role,
      text: turn.versions.find(({ id }) => id === turn.activeVersionId)!.text,
      attachments: []
    }))
  };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const invalid = expect.objectContaining({ kind: 'invalid_input' });

test('round-trips an exact note tool identifier through its model transport schema', () => {
  const schema = modelInput(z.object({ id: pageIdSchema }));
  const id = pageIdSchema.parse(9007199254740993n);
  const encoded = { id: '9007199254740993' };

  expect(z.encode(schema, { id })).toEqual(encoded);
  expect(z.decode(schema, encoded)).toEqual({ id });
});

describe('assistant chats', () => {
  test('opens one chat per start key and lists chats newest first with previews', async () => {
    const { notes, answer } = await open();
    const first = notes.newAssistantNote({ key: 'a' });

    expect(notes.newAssistantNote({ key: 'a' }).id).toBe(first.id);
    answer(first.id, '**Mitosis** divides a cell.');
    const second = notes.newAssistantNote({ key: 'b' });

    const page = notes.assistantChats({ limit: 1 });

    expect(page.items.map(({ id, preview }) => ({ id, preview }))).toStrictEqual([
      { id: second.id, preview: null }
    ]);
    expect(page.next).toBe(second.id);
    expect(notes.assistantChats({ limit: 1, before: second.id })).toStrictEqual({
      items: [expect.objectContaining({ id: first.id, preview: 'Mitosis divides a cell.' })],
      next: null
    });
    expect(notes.assistantNote({}).id).toBe(second.id);
  });

  test('binds one private chat to a notebook and refuses other notes', async () => {
    const { notes } = await open();
    const notebook = notes.create({ title: 'Biology' });
    const chat = notes.noteAssistant({ noteId: notebook.id });

    expect(notes.noteAssistant({ noteId: notebook.id }).id).toBe(chat.id);
    expect(() => notes.noteAssistant({ noteId: chat.id })).toThrow(invalid);
    expect(() => notes.assistantNote({ id: notebook.id })).toThrow(invalid);
  });

  test('publishes an Assistant reply after its captured attachment becomes available', async () => {
    const { app, ai, notes } = await open();
    const chat = notes.newAssistantNote({ key: 'captured-chat' });
    const source = app.get(SourcesService).create({
      name: 'cells.txt',
      bytes: new TextEncoder().encode('Cells divide.'),
      projectId: null
    });

    ai.next(app.get(AssistantAgent), {
      input: { messages: [{ role: 'user', content: 'What divides?' }] },
      output: 'The cell divides.'
    });
    const request = notes.ask({
      noteId: chat.id,
      intentKey: 'cells',
      expectedSelectionRevision: 0n,
      text: 'What divides?',
      sourceIds: [source.id]
    });

    expect(notes.replySnapshot(request).pendingAttachments).toMatchObject([
      { sourceId: source.id }
    ]);

    await app.get(OutboxDispatcher).dispatch();
    const control = app.get(WorkflowControlService);
    const [run] = await control.list({ workflow: 'notes.reply' });

    expect(await control.result(run!.id)).toBe(String(request.versionId));
    expect(notes.message({ id: request.messageId }).versions).toMatchObject([
      { id: request.versionId, status: 'complete', text: 'The cell divides.' }
    ]);
    ai.verify();
  });

  test('retains a failed Assistant turn until the next committed question supersedes it', async () => {
    const { app, ai, notes } = await open();
    const chat = notes.newAssistantNote({ key: 'retry-chat' });
    const input = { noteId: chat.id, expectedSelectionRevision: 0n, text: 'What divides?' };

    ai.failNext(app.get(AssistantAgent), {
      input: { messages: [{ role: 'user', content: input.text }] },
      error: new StudyError('invalid_input', 'Reply could not be generated')
    });
    const first = notes.ask({ ...input, intentKey: 'first' });

    await app.get(OutboxDispatcher).dispatch();
    const control = app.get(WorkflowControlService);
    const [run] = await control.list({ workflow: 'notes.reply' });

    await expect(control.result(run!.id)).rejects.toThrow(
      expect.objectContaining({ cause: expect.objectContaining({ name: 'invalid_input' }) })
    );
    expect(notes.message({ id: first.messageId }).activeVersionId).toBe(first.versionId);
    ai.next(app.get(AssistantAgent), {
      input: {
        messages: [
          { role: 'user', content: input.text },
          { role: 'user', content: 'What does mitosis do?' }
        ]
      },
      output: 'Mitosis divides the nucleus.'
    });
    const next = notes.ask({ ...input, intentKey: 'second', text: 'What does mitosis do?' });

    expect(notes.thread({ noteId: chat.id, limit: 10 }).items.map((message) => message.id)).toEqual(
      [first.userMessageId, next.userMessageId, next.messageId]
    );
    await app.get(OutboxDispatcher).dispatch();
    const runs = await control.list({ workflow: 'notes.reply' });
    const current = runs.find((item) => item.id !== run!.id);

    expect(await control.result(current!.id)).toBe(String(next.versionId));
    ai.verify();
  });

  test('refuses an ask whose selection changed', async () => {
    const { notes } = await open();
    const notebook = notes.create({ title: 'Biology' });

    expect(() =>
      notes.ask({
        noteId: notebook.id,
        intentKey: 'k',
        expectedSelectionRevision: 7n,
        text: 'Why?'
      })
    ).toThrow(invalid);
    expect(notes.thread({ noteId: notebook.id, limit: 10 }).items).toStrictEqual([]);
  });
});

describe('assistant memory', () => {
  test('summarizes long chats into memory that later replies follow', async () => {
    const { app, ai, notes, replies, ask, answer } = await open();
    const chat = notes.newAssistantNote({ key: 'long' });
    const question = ask(chat.id, 'q'.repeat(60_000));
    const reply = answer(chat.id, 'a'.repeat(50_000));
    const latest = ask(chat.id, 'And then?');
    const turns = snapshot(chat.id, [question, reply, latest]);

    ai.next(app.get(AssistantCompactionAgent), {
      input: {
        previous: '',
        messages: [
          { role: 'user', text: 'q'.repeat(60_000) },
          { role: 'assistant', text: 'a'.repeat(50_000) }
        ]
      },
      output: ' Cells divide by mitosis. '
    });

    const memory = await replies.prepareContext(turns);

    expect(memory).toStrictEqual({
      noteId: chat.id,
      throughMessageId: reply.id,
      summary: 'Cells divide by mitosis.',
      updatedAtMs: 1_000_000n
    });
    expect(notes.assistantMemory(chat.id)).toStrictEqual(memory);
    expect(notes.assistantContext({ noteId: chat.id }).lastCompactedAtMs).toBe(1_000_000n);
    expect(await replies.prepareContext(turns)).toStrictEqual(memory);

    ai.next(app.get(AssistantAgent), {
      input: {
        messages: [
          {
            role: 'assistant',
            content:
              'Summary of earlier note (context, not a new request):\nCells divide by mitosis.'
          },
          { role: 'user', content: 'And then?' }
        ]
      },
      output: 'Cytokinesis.'
    });

    expect(await replies.reply(turns, memory)).toBe('Cytokinesis.');
    ai.verify();
  });

  test('keeps short chats whole and memory moving forward', async () => {
    const { notes, replies, ask, answer } = await open();
    const chat = notes.newAssistantNote({ key: 'short' });
    const first = ask(chat.id, 'What is a cell?');
    const second = answer(chat.id, 'The unit of life.');

    expect(await replies.prepareContext(snapshot(chat.id, [first, second]))).toBeNull();

    const newer = { noteId: chat.id, throughMessageId: second.id, summary: 'B', updatedAtMs: 2n };

    notes.saveAssistantMemory(newer);
    notes.saveAssistantMemory({ ...newer, throughMessageId: first.id, summary: 'A' });
    expect(notes.assistantMemory(chat.id)).toStrictEqual(newer);
  });

  test('a failed summary leaves memory unchanged', async () => {
    const { app, ai, notes, replies, ask } = await open();
    const chat = notes.newAssistantNote({ key: 'fail' });
    const question = ask(chat.id, 'q'.repeat(99_999));
    const latest = ask(chat.id, 'Next');

    ai.failNext(app.get(AssistantCompactionAgent), {
      input: { previous: '', messages: [{ role: 'user', text: 'q'.repeat(99_999) }] },
      error: new StudyError('transient', 'Provider unavailable')
    });

    await expect(replies.prepareContext(snapshot(chat.id, [question, latest]))).rejects.toThrow(
      expect.objectContaining({ kind: 'transient' })
    );
    expect(notes.assistantMemory(chat.id)).toBeNull();
    ai.verify();
  });
});

describe('assistant tools', () => {
  test('runs a changing tool once per question and replays its receipt', async () => {
    const { app, ai, notes, replies, ask } = await open();
    const settings = app.get(SettingsService);
    const chat = notes.newAssistantNote({ key: 'tools' });
    const question = ask(chat.id, 'Show ten new cards per day.');
    const turns = snapshot(chat.id, [question]);
    const input = { messages: [{ role: 'user' as const, content: 'Show ten new cards per day.' }] };

    ai.next(app.get(AssistantAgent), {
      input,
      output: 'Done.',
      tools: [{ name: 'update_review_settings', params: { newCardsPerDay: 10 } }]
    });

    expect(await replies.reply(turns, null)).toBe('Done.');
    expect(settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 10 });

    const key = {
      versionId: question.activeVersionId!,
      name: 'update_review_settings',
      ordinal: 1
    };

    expect(notes.retainAssistantTool({ ...key, input: { newCardsPerDay: 10 } })).toStrictEqual({
      input: { newCardsPerDay: 10 },
      result: { newCardsPerDay: 10 }
    });

    settings.saveReviewSettings({ newCardsPerDay: 3 });
    ai.next(app.get(AssistantAgent), {
      input,
      output: 'Done again.',
      tools: [{ name: 'update_review_settings', params: { newCardsPerDay: 10 } }]
    });

    expect(await replies.reply(turns, null)).toBe('Done again.');
    expect(settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 3 });
    ai.verify();
  });

  test('retains intents and refuses a changed one', async () => {
    const { notes, ask } = await open();
    const chat = notes.newAssistantNote({ key: 'receipts' });
    const question = ask(chat.id, 'Rename my page.');
    const key = { versionId: question.activeVersionId!, name: 'save_page', ordinal: 1 };

    expect(notes.retainAssistantTool({ ...key, input: { a: 1 } })).toStrictEqual({
      input: { a: 1 }
    });
    expect(notes.retainAssistantTool({ ...key, input: { a: 2 } })).toStrictEqual({
      input: { a: 1 }
    });
    expect(notes.completeAssistantTool({ ...key, result: 'saved' })).toBe('saved');
    expect(notes.retainAssistantTool({ ...key, input: { a: 1 } })).toStrictEqual({
      input: { a: 1 },
      result: 'saved'
    });
  });

  test('scoped chats reach only their notebook', async () => {
    const { app, ai, notes, replies, ask } = await open();
    const notebook = notes.create({ title: 'Biology' });
    const chat = notes.noteAssistant({ noteId: notebook.id });
    const question = ask(chat.id, 'What is in this note?');

    ai.next(app.get(NoteAssistantAgent), {
      input: { messages: [{ role: 'user', content: 'What is in this note?' }] },
      output: 'Nothing yet.',
      tools: [{ name: 'note_history', params: { limit: 10 } }]
    });

    expect(await replies.reply(snapshot(chat.id, [question]), null)).toBe('Nothing yet.');
    ai.verify();
  });

  test('a failed reply surfaces its error', async () => {
    const { app, ai, notes, replies, ask } = await open();
    const chat = notes.newAssistantNote({ key: 'broken' });
    const question = ask(chat.id, 'Hello');

    ai.failNext(app.get(AssistantAgent), {
      input: { messages: [{ role: 'user', content: 'Hello' }] },
      error: new StudyError('rate_limited', 'Usage limit reached')
    });

    await expect(replies.reply(snapshot(chat.id, [question]), null)).rejects.toThrow(
      expect.objectContaining({ kind: 'rate_limited' })
    );
    ai.verify();
  });
});
