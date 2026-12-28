import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { StudyError } from '#api/errors';
import type { NoteId } from '#api/ids';
import { DatabaseService } from '#core/database';
import { OutboxDispatcher } from '#core/outbox';
import { WorkflowControlService } from '#core/workflows';
import { SettingsService } from '#settings';
import { SourcesService } from '#sources';

import type { ChatMessage } from '../entities/chat-message.entity.ts';
import type { ReplySnapshot } from '../entities/reply.entity.ts';
import { NotesRepository } from '../notes.repository.ts';
import { NotesService } from '../notes.service.ts';
import { AssistantRepliesService } from './assistant-replies.service.ts';
import { transcript } from './support/assistant-text.ts';

const apps: TestApp[] = [];

async function open() {
  const model = new FakeModel();
  const compaction = new FakeModel();
  const titles = new FakeModel();
  const app = await createTestApp({
    clock: new TestClock(1_000_000),
    configure: (builder) =>
      overrideModels(builder, { smart: model, medium: compaction, tiny: titles })
  });

  apps.push(app);

  const notes = app.get(NotesService);
  const database = app.get(DatabaseService);
  const repository = app.get(NotesRepository);

  return {
    app,
    model,
    compaction,
    titles,
    notes,
    /** Starts the requested runs of a workflow and waits for all of them to finish. */
    async settle(workflow: string) {
      await app.get(OutboxDispatcher).dispatch();
      const control = app.get(WorkflowControlService);
      const runs = await control.list({ workflow });

      await Promise.allSettled(runs.map((run) => control.result(run.id)));

      return runs.length;
    },
    replies: app.get(AssistantRepliesService),
    async ask(noteId: NoteId, text: string) {
      return notes.postMessage({ noteId, text, requestReply: false });
    },
    async answer(noteId: NoteId, text: string): Promise<ChatMessage> {
      return database.transaction(['notes'], async (tx) => {
        const id = await repository.insertMessage(tx, {
          note_id: noteId,
          role: 'assistant',
          capture_key: null,
          format: 'text',
          thread_root: null,
          created_at: 1000n
        });

        await repository.insertSelectedVersion(tx, {
          message_id: id,
          number: 1n,
          origin: 'answer',
          status: 'complete',
          text,
          created_at: 1000n
        });

        return (await repository.message(tx, id))!;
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

describe('assistant chats', () => {
  test('opens one chat per start key and lists chats newest first with previews', async () => {
    const { notes, answer } = await open();
    const first = await notes.newAssistantNote({ key: 'a' });

    expect((await notes.newAssistantNote({ key: 'a' })).id).toBe(first.id);
    await answer(first.id, '**Mitosis** divides a cell.');
    const second = await notes.newAssistantNote({ key: 'b' });

    const page = await notes.assistantChats({ limit: 1 });

    expect(page.items.map(({ id, preview }) => ({ id, preview }))).toStrictEqual([
      { id: second.id, preview: null }
    ]);
    expect(page.next).toBe(second.id);
    expect(await notes.assistantChats({ limit: 1, before: second.id })).toStrictEqual({
      items: [expect.objectContaining({ id: first.id, preview: 'Mitosis divides a cell.' })],
      next: null
    });
    expect((await notes.assistantNote({})).id).toBe(second.id);
  });

  test('binds one private chat to a notebook and refuses other notes', async () => {
    const { notes } = await open();
    const notebook = await notes.create({ title: 'Biology' });
    const chat = await notes.noteAssistant({ noteId: notebook.id });

    expect((await notes.noteAssistant({ noteId: notebook.id })).id).toBe(chat.id);
    await expect(notes.noteAssistant({ noteId: chat.id })).rejects.toThrow(invalid);
    await expect(notes.assistantNote({ id: notebook.id })).rejects.toThrow(invalid);
  });

  test('publishes an Assistant reply after its captured attachment becomes available', async () => {
    const { app, model, notes } = await open();
    const chat = await notes.newAssistantNote({ key: 'captured-chat' });
    const source = await app.get(SourcesService).create({
      name: 'cells.txt',
      bytes: new TextEncoder().encode('Cells divide.'),
      projectId: null
    });

    model.reply('The cell divides.');
    const request = await notes.ask({
      noteId: chat.id,
      intentKey: 'cells',
      expectedSelectionRevision: 0n,
      text: 'What divides?',
      sourceIds: [source.id]
    });

    expect((await notes.replySnapshot(request)).pendingAttachments).toMatchObject([
      { sourceId: source.id }
    ]);

    await app.get(OutboxDispatcher).dispatch();
    const control = app.get(WorkflowControlService);
    const [run] = await control.list({ workflow: 'notes.reply' });

    expect(await control.result(run!.id)).toBe(String(request.versionId));
    expect((await notes.message({ id: request.messageId })).versions).toMatchObject([
      { id: request.versionId, status: 'complete', text: 'The cell divides.' }
    ]);
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      transcript([{ role: 'user', content: 'What divides?' }])
    ]);
  });

  test('retains a failed Assistant turn until the next committed question supersedes it', async () => {
    const { app, model, notes } = await open();
    const chat = await notes.newAssistantNote({ key: 'retry-chat' });
    const input = { noteId: chat.id, expectedSelectionRevision: 0n, text: 'What divides?' };

    model.reply(new StudyError('invalid_input', 'Reply could not be generated'));
    const first = await notes.ask({ ...input, intentKey: 'first' });

    await app.get(OutboxDispatcher).dispatch();
    const control = app.get(WorkflowControlService);
    const [run] = await control.list({ workflow: 'notes.reply' });

    await expect(control.result(run!.id)).rejects.toThrow(
      expect.objectContaining({ cause: expect.objectContaining({ name: 'invalid_input' }) })
    );
    expect((await notes.message({ id: first.messageId })).activeVersionId).toBe(first.versionId);
    model.reply('Mitosis divides the nucleus.');
    const next = await notes.ask({ ...input, intentKey: 'second', text: 'What does mitosis do?' });

    expect(
      (await notes.thread({ noteId: chat.id, limit: 10 })).items.map((message) => message.id)
    ).toEqual([first.userMessageId, next.userMessageId, next.messageId]);
    await app.get(OutboxDispatcher).dispatch();
    const runs = await control.list({ workflow: 'notes.reply' });
    const current = runs.find((item) => item.id !== run!.id);

    expect(await control.result(current!.id)).toBe(String(next.versionId));
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      transcript([{ role: 'user', content: input.text }]),
      transcript([
        { role: 'user', content: input.text },
        { role: 'user', content: 'What does mitosis do?' }
      ])
    ]);
  });

  test('names a chat from its conversation once the first question is answered', async () => {
    const { model, titles, notes, settle } = await open();
    const chat = await notes.newAssistantNote({ key: 'named' });
    const text = 'What divides a cell?\nBriefly.';
    const question = { noteId: chat.id, intentKey: 'one', text };

    model.reply('Mitosis.');
    titles.reply('Cell Division');
    await notes.assistantAsk(question);
    expect(await notes.get({ id: chat.id })).toMatchObject({
      title: text,
      titleSource: 'provisional'
    });

    await settle('notes.reply');
    expect(await settle('notes.title')).toBe(1);
    expect(JSON.parse(titles.lastCall!.lastUserMessage!)).toStrictEqual({
      title: text,
      messages: [
        { role: 'user', text },
        { role: 'assistant', text: 'Mitosis.' }
      ]
    });
    const named = { title: 'Cell Division', titleSource: 'generated' };

    expect(await notes.get({ id: chat.id })).toMatchObject(named);

    await notes.assistantAsk(question);
    model.reply('Two.');
    await notes.assistantAsk({ noteId: chat.id, intentKey: 'two', text: 'How many cells?' });
    await settle('notes.reply');
    expect(await settle('notes.title')).toBe(1);
    expect(await notes.get({ id: chat.id })).toMatchObject(named);
  });

  test('keeps the first question as the title until a later answer names the chat', async () => {
    const { model, titles, notes, settle } = await open();
    const chat = await notes.newAssistantNote({ key: 'retried' });

    model.reply('Mitosis.');
    titles.reply(new StudyError('invalid_input', 'Title could not be generated'));
    await notes.assistantAsk({ noteId: chat.id, intentKey: 'one', text: 'What divides a cell?' });
    await settle('notes.reply');
    await settle('notes.title');

    model.reply('Two.');
    titles.reply('Cell Division');
    await notes.assistantAsk({ noteId: chat.id, intentKey: 'two', text: 'How many cells?' });
    expect((await notes.get({ id: chat.id })).title).toBe('What divides a cell?');

    await settle('notes.reply');
    expect(await settle('notes.title')).toBe(2);
    expect((await notes.get({ id: chat.id })).title).toBe('Cell Division');
  });

  test('leaves a renamed chat alone', async () => {
    const { model, notes, settle } = await open();
    const chat = await notes.newAssistantNote({ key: 'renamed' });

    await notes.rename({ id: chat.id, title: 'Exam prep' });
    model.reply('Mitosis.');
    await notes.assistantAsk({ noteId: chat.id, intentKey: 'one', text: 'What divides a cell?' });
    await settle('notes.reply');
    expect(await settle('notes.title')).toBe(0);
    expect((await notes.get({ id: chat.id })).title).toBe('Exam prep');
  });

  test('regenerates a title from the whole chat, even a renamed one', async () => {
    const { model, titles, notes, settle } = await open();
    const chat = await notes.newAssistantNote({ key: 'regenerated' });
    const turns = [
      ['What divides a cell?', 'Mitosis.'],
      ['How many cells?', 'Two.']
    ] as const;

    await notes.rename({ id: chat.id, title: 'Exam prep' });

    for (const [text, answer] of turns) {
      model.reply(answer);
      await notes.assistantAsk({ noteId: chat.id, intentKey: text, text });
      await settle('notes.reply');
    }

    titles.reply('Cell Division');
    await notes.requestTitle({ noteId: chat.id });
    expect(await settle('notes.title')).toBe(1);
    expect(JSON.parse(titles.lastCall!.lastUserMessage!)).toStrictEqual({
      title: 'Exam prep',
      messages: turns.flatMap(([text, answer]) => [
        { role: 'user', text },
        { role: 'assistant', text: answer }
      ])
    });
    expect(await notes.get({ id: chat.id })).toMatchObject({
      title: 'Cell Division',
      titleSource: 'generated'
    });
  });

  test('regenerates a title when the last reply failed', async () => {
    const { model, titles, notes, settle } = await open();
    const chat = await notes.newAssistantNote({ key: 'failed-reply' });
    const text = 'What divides a cell?';

    model.reply(new StudyError('invalid_input', 'Reply could not be generated'));
    await notes.assistantAsk({ noteId: chat.id, intentKey: 'one', text });
    await settle('notes.reply');

    titles.reply('Cell Division');
    await notes.requestTitle({ noteId: chat.id });
    await settle('notes.title');
    expect(JSON.parse(titles.lastCall!.lastUserMessage!).messages).toStrictEqual([
      { role: 'user', text }
    ]);
    expect((await notes.get({ id: chat.id })).title).toBe('Cell Division');
  });

  test('titles notebooks only when the preference asks for it', async () => {
    const { compaction, notes, settle } = await open();
    const notebook = await notes.createUntitledNote({});

    compaction.reply('Mitosis.');
    await notes.ask({
      noteId: notebook.id,
      intentKey: 'one',
      expectedSelectionRevision: 0n,
      text: 'What divides a cell?'
    });
    await settle('notes.reply');
    expect(await settle('notes.title')).toBe(0);
  });

  test('refuses an ask whose selection changed', async () => {
    const { notes } = await open();
    const notebook = await notes.create({ title: 'Biology' });

    await expect(
      notes.ask({
        noteId: notebook.id,
        intentKey: 'k',
        expectedSelectionRevision: 7n,
        text: 'Why?'
      })
    ).rejects.toThrow(invalid);
    expect((await notes.thread({ noteId: notebook.id, limit: 10 })).items).toStrictEqual([]);
  });
});

describe('assistant memory', () => {
  test('summarizes long chats into memory that later replies follow', async () => {
    const { model, compaction, notes, replies, ask, answer } = await open();
    const chat = await notes.newAssistantNote({ key: 'long' });
    const question = await ask(chat.id, 'q'.repeat(60_000));
    const reply = await answer(chat.id, 'a'.repeat(50_000));
    const latest = await ask(chat.id, 'And then?');
    const turns = snapshot(chat.id, [question, reply, latest]);

    compaction.reply(' Cells divide by mitosis. ');

    const memory = await replies.prepareContext(turns);

    expect(memory).toStrictEqual({
      noteId: chat.id,
      throughMessageId: reply.id,
      summary: 'Cells divide by mitosis.',
      updatedAtMs: 1_000_000n
    });
    expect(await notes.assistantMemory(chat.id)).toStrictEqual(memory);
    expect((await notes.assistantContext({ noteId: chat.id })).lastCompactedAtMs).toBe(1_000_000n);
    expect(await replies.prepareContext(turns)).toStrictEqual(memory);

    model.reply('Cytokinesis.');

    expect(await replies.reply(turns, memory)).toBe('Cytokinesis.');
    expect(compaction.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      JSON.stringify({
        previous: '',
        messages: [
          { role: 'user', text: 'q'.repeat(60_000) },
          { role: 'assistant', text: 'a'.repeat(50_000) }
        ]
      })
    ]);
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      transcript([
        {
          role: 'assistant',
          content: 'Summary of earlier note (context, not a new request):\nCells divide by mitosis.'
        },
        { role: 'user', content: 'And then?' }
      ])
    ]);
  });

  test('keeps short chats whole and memory moving forward', async () => {
    const { notes, replies, ask, answer } = await open();
    const chat = await notes.newAssistantNote({ key: 'short' });
    const first = await ask(chat.id, 'What is a cell?');
    const second = await answer(chat.id, 'The unit of life.');

    expect(await replies.prepareContext(snapshot(chat.id, [first, second]))).toBeNull();

    const newer = { noteId: chat.id, throughMessageId: second.id, summary: 'B', updatedAtMs: 2n };

    await notes.saveAssistantMemory(newer);
    await notes.saveAssistantMemory({ ...newer, throughMessageId: first.id, summary: 'A' });
    expect(await notes.assistantMemory(chat.id)).toStrictEqual(newer);
  });

  test('a failed summary leaves memory unchanged', async () => {
    const { compaction, notes, replies, ask } = await open();
    const chat = await notes.newAssistantNote({ key: 'fail' });
    const question = await ask(chat.id, 'q'.repeat(99_999));
    const latest = await ask(chat.id, 'Next');

    compaction.reply(new StudyError('transient', 'Provider unavailable'));

    await expect(replies.prepareContext(snapshot(chat.id, [question, latest]))).rejects.toThrow(
      expect.objectContaining({ kind: 'transient' })
    );
    expect(await notes.assistantMemory(chat.id)).toBeNull();
    expect(compaction.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      JSON.stringify({ previous: '', messages: [{ role: 'user', text: 'q'.repeat(99_999) }] })
    ]);
  });
});

describe('assistant tools', () => {
  test('runs a changing tool once per question and replays its receipt', async () => {
    const { app, model, notes, replies, ask } = await open();
    const settings = app.get(SettingsService);
    const chat = await notes.newAssistantNote({ key: 'tools' });
    const question = await ask(chat.id, 'Show ten new cards per day.');
    const turns = snapshot(chat.id, [question]);
    const call = { toolCalls: [{ name: 'update_review_settings', input: { newCardsPerDay: 10 } }] };

    model.reply(call, 'Done.');

    expect(await replies.reply(turns, null)).toBe('Done.');
    expect(await settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 10 });

    const key = {
      versionId: question.activeVersionId!,
      name: 'update_review_settings',
      ordinal: 1
    };

    expect(
      await notes.retainAssistantTool({ ...key, input: { newCardsPerDay: 10 } })
    ).toStrictEqual({
      input: { newCardsPerDay: 10 },
      result: { newCardsPerDay: 10 }
    });

    await settings.saveReviewSettings({ newCardsPerDay: 3 });
    model.reply(call, 'Done again.');

    expect(await replies.reply(turns, null)).toBe('Done again.');
    expect(await settings.reviewSettings()).toStrictEqual({ newCardsPerDay: 3 });
    expect(model.calls).toHaveLength(4);
    const prompt = transcript([{ role: 'user', content: 'Show ten new cards per day.' }]);

    expect(model.calls[0]?.lastUserMessage).toBe(prompt);
    expect(model.calls[2]?.lastUserMessage).toBe(prompt);
    expect(model.calls[3]?.toolResults).toEqual([
      expect.objectContaining({ toolName: 'update_review_settings', output: expect.anything() })
    ]);
  });

  test('retains intents and refuses a changed one', async () => {
    const { notes, ask } = await open();
    const chat = await notes.newAssistantNote({ key: 'receipts' });
    const question = await ask(chat.id, 'Rename my page.');
    const key = { versionId: question.activeVersionId!, name: 'save_page', ordinal: 1 };

    expect(await notes.retainAssistantTool({ ...key, input: { a: 1 } })).toStrictEqual({
      input: { a: 1 }
    });
    expect(await notes.retainAssistantTool({ ...key, input: { a: 2 } })).toStrictEqual({
      input: { a: 1 }
    });
    expect(await notes.completeAssistantTool({ ...key, result: 'saved' })).toBe('saved');
    expect(await notes.retainAssistantTool({ ...key, input: { a: 1 } })).toStrictEqual({
      input: { a: 1 },
      result: 'saved'
    });
  });

  test.each(['assistant', 'note assistant'])(
    'the %s finds a function and runs code that changes data',
    async (agent) => {
      const { model, notes, replies, ask } = await open();
      const notebook = await notes.create({ title: 'Biology' });
      const chat =
        agent === 'assistant'
          ? await notes.newAssistantNote({ key: 'code' })
          : await notes.noteAssistant({ noteId: notebook.id });
      const question = await ask(chat.id, 'Create a subject for each of my two exams.');
      const code = `for (const name of ['Physics', 'Chemistry']) await study.projects.create({ name });
        return (await study.projects.list({ limit: 10 })).items.length;`;

      model.reply(
        { toolCalls: [{ name: 'find_study_functions', input: { query: 'create project' } }] },
        { toolCalls: [{ name: 'run_code', input: { code } }] },
        'Both subjects are ready.'
      );

      expect(await replies.reply(snapshot(chat.id, [question]), null)).toBe(
        'Both subjects are ready.'
      );
      expect(JSON.stringify(model.calls[1]?.toolResults)).toContain('study.projects.create');
      expect(model.calls[2]?.toolResults).toEqual([
        expect.objectContaining({
          toolName: 'run_code',
          output: expect.objectContaining({
            status: 'done',
            result: '2',
            changes: ['study.projects.create', 'study.projects.create']
          })
        })
      ]);
    }
  );

  test('answering again does not repeat the changes code made', async () => {
    const { app, model, notes, replies, ask } = await open();
    const chat = await notes.newAssistantNote({ key: 'code again' });
    const question = await ask(chat.id, 'Create a Physics subject.');
    const create = (name: string) => ({
      toolCalls: [
        { name: 'run_code', input: { code: `await study.projects.create({ name: '${name}' });` } }
      ]
    });
    const answer = () => replies.reply(snapshot(chat.id, [question]), null);

    model.reply(create('Physics'), 'Ready.', create('Physics'), 'Still ready.');
    expect(await answer()).toBe('Ready.');
    expect(await answer()).toBe('Still ready.');

    model.reply(create('Physics again'), 'It was already there.');
    expect(await answer()).toBe('It was already there.');
    expect(model.calls.at(-1)?.toolResults).toMatchObject([
      { output: { status: 'skipped', earlier: { result: { changes: ['study.projects.create'] } } } }
    ]);
    expect((await app.client.projects.list({ limit: 10 })).items).toMatchObject([
      { name: 'Physics' }
    ]);
  });

  test('scoped chats reach only their notebook', async () => {
    const { model, notes, replies, ask } = await open();
    const notebook = await notes.create({ title: 'Biology' });
    const chat = await notes.noteAssistant({ noteId: notebook.id });
    const question = await ask(chat.id, 'What is in this note?');

    model.reply({ toolCalls: [{ name: 'note_history', input: { limit: 10 } }] }, 'Nothing yet.');

    expect(await replies.reply(snapshot(chat.id, [question]), null)).toBe('Nothing yet.');
    expect(model.calls[0]?.lastUserMessage).toBe(
      transcript([{ role: 'user', content: 'What is in this note?' }])
    );
    expect(model.calls[1]?.toolResults).toEqual([
      expect.objectContaining({ toolName: 'note_history', output: expect.anything() })
    ]);
  });

  test('a failed reply surfaces its error', async () => {
    const { model, notes, replies, ask } = await open();
    const chat = await notes.newAssistantNote({ key: 'broken' });
    const question = await ask(chat.id, 'Hello');

    model.reply(new StudyError('rate_limited', 'Usage limit reached'));

    await expect(replies.reply(snapshot(chat.id, [question]), null)).rejects.toThrow(
      expect.objectContaining({ kind: 'rate_limited' })
    );
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      transcript([{ role: 'user', content: 'Hello' }])
    ]);
  });
});
