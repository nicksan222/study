import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { WorkflowEvents } from '@nestjs/workflows';
import { executionIdSchema } from '@study/server/api';
import { createTestApp } from '@study/server/testing';
import { filter, firstValueFrom } from 'rxjs';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { StudyError } from '#api/errors';
import { OutboxDispatcher } from '#core/outbox';
import { AgentProgressService, WorkflowControlService } from '#core/workflows';
import { ProjectsService } from '#projects';
import { SourcesService } from '#sources';

import { webSite } from '../../../../test/testing/web-site.stub.ts';
import { NoteMode } from '../../entities/note-mode.entity.ts';
import { NotesService } from '../../notes.service.ts';
import { NoteReplyGenerationService } from '../note-reply-generation.service.ts';

test('an assistant question publishes one reply and leaves readable progress', async () => {
  const model = new FakeModel();
  const app = await createTestApp({
    configure: (builder) => overrideModels(builder, { smart: model })
  });

  onTestFinished(() => app.close());
  const notes = app.get(NotesService);
  const control = app.get(WorkflowControlService);
  const progress = app.get(AgentProgressService);
  const chat = await notes.newAssistantNote({ key: 'biology' });
  const question = 'What does mitosis produce?';
  const answer = 'Two genetically identical daughter cells.';

  model.reply(answer);

  const request = await notes.assistantAsk({ noteId: chat.id, text: question, intentKey: 'one' });

  await app.get(OutboxDispatcher).dispatch();
  const runs = await control.list({ workflow: 'notes.reply' });

  expect(runs).toHaveLength(1);
  const run = runs[0]!;

  await expect(control.result(run.id)).resolves.toBe(String(request.versionId));
  expect((await notes.thread({ noteId: chat.id, limit: 10 })).items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: request.messageId,
        versions: [expect.objectContaining({ status: 'complete', text: answer })]
      })
    ])
  );
  expect(await progress.snapshot({ executionId: executionIdSchema.parse(run.id) })).toMatchObject([
    { status: 'completed', text: answer }
  ]);

  await app.get(OutboxDispatcher).dispatch();
  expect(await control.list({ workflow: 'notes.reply' })).toHaveLength(1);
  expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
    expect.stringContaining(`[User]\n${question}`)
  ]);
});

test('a suspended reply retries after a committed configuration change', async () => {
  const model = new FakeModel([new StudyError('config', 'Select a model')]);
  const app = await createTestApp({
    configure: (builder) => overrideModels(builder, { smart: model })
  });

  onTestFinished(() => app.close());
  const notes = app.get(NotesService);
  const control = app.get(WorkflowControlService);
  const chat = await notes.newAssistantNote({ key: 'configure' });
  const question = 'What stores DNA?';
  const suspended = firstValueFrom(
    app
      .get(WorkflowEvents)
      .events$.pipe(
        filter((event) => event.type === 'workflow-suspended' && event.workflow === 'notes.reply')
      )
  );
  const request = await notes.assistantAsk({ noteId: chat.id, text: question, intentKey: 'one' });

  await app.get(OutboxDispatcher).dispatch();
  const { id } = await suspended;

  expect((await notes.message({ id: request.messageId })).versions[0]?.status).toBe('pending');
  model.reply('The nucleus.');
  const preferences = await app.client.settings.appSettings({});

  await app.client.settings.saveAppSettings({ ...preferences, zoomPercent: 110 });
  await expect(control.result(id)).resolves.toBe(String(request.versionId));
  expect((await notes.message({ id: request.messageId })).versions).toMatchObject([
    { id: request.versionId, status: 'complete', text: 'The nucleus.' }
  ]);
  const prompt = expect.stringContaining(`[User]\n${question}`);

  expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([prompt, prompt]);
});

test.each(['assistant', 'conversion', 'notebook'] as const)(
  'an asynchronously rejected %s snapshot does not start generation',
  async (kind) => {
    const model = new FakeModel(['Generation should not start.']);
    await using app = await createTestApp({
      configure: (builder) => overrideModels(builder, { smart: model, medium: model, tiny: model })
    });
    const notes = app.get(NotesService);
    const mode = kind === 'assistant' ? NoteMode.Assistant : NoteMode.Notebook;
    const note =
      kind === 'assistant'
        ? await notes.newAssistantNote({ key: 'verification' })
        : await notes.create({ title: 'Cell cycle' });
    const text = 'What does mitosis produce?';
    let request;

    if (kind === 'conversion') {
      const posted = await notes.postMessage({ noteId: note.id, text, requestReply: false });

      request = await notes.convertMessage({
        messageId: posted.id,
        expectedActiveVersionId: posted.activeVersionId!,
        strategyId: 'chatgpt'
      });
    } else
      request = await notes.ask({
        noteId: note.id,
        text,
        expectedSelectionRevision: 0n,
        intentKey: 'verification'
      });

    const snapshot = await notes.requireReplySnapshot(request);
    const failure = new StudyError('cancelled', 'Reply snapshot retired');
    const verification = Promise.reject(failure);

    void verification.catch(() => {});
    const result = await app
      .get(NoteReplyGenerationService)
      .generate(snapshot, mode, {}, () => verification)
      .catch((error: unknown) => error);

    expect(model.calls).toHaveLength(0);
    expect(result).toBe(failure);
  }
);

test.each(['invalid_input', 'unsupported'] as const)(
  'a notebook reply the provider refuses as %s stays in the note with its failure',
  async (kind) => {
    const model = new FakeModel([new StudyError(kind, 'The provider refused the request')]);
    await using app = await createTestApp({
      configure: (builder) => overrideModels(builder, { medium: model })
    });
    const notes = app.get(NotesService);
    const control = app.get(WorkflowControlService);
    const note = await notes.create({ title: 'Cell cycle' });
    const request = await notes.ask({
      noteId: note.id,
      expectedSelectionRevision: 0n,
      text: 'What does mitosis produce?',
      intentKey: 'refused'
    });

    await app.get(OutboxDispatcher).dispatch();
    const [run] = await control.list({ workflow: 'notes.reply' });

    await expect(control.result(run!.id)).rejects.toMatchObject({ cause: { name: kind } });
    expect((await notes.message({ id: request.messageId })).versions).toMatchObject([
      { id: request.versionId, status: 'pending' }
    ]);
  }
);

test('a stale settlement cannot discard a pending reply or mark a conversion failed', async () => {
  const app = await createTestApp();

  onTestFinished(() => app.close());
  const notes = app.get(NotesService);
  const note = await notes.create({ title: 'Cell cycle' });
  const reply = await notes.ask({
    noteId: note.id,
    expectedSelectionRevision: 0n,
    text: 'What divides during mitosis?',
    intentKey: 'mitosis'
  });
  const posted = await notes.postMessage({
    noteId: note.id,
    text: 'Cell cycle\nMitosis',
    requestReply: false
  });
  const conversion = await notes.convertMessage({
    messageId: posted.id,
    expectedActiveVersionId: posted.activeVersionId!,
    strategyId: 'chatgpt'
  });
  const owner = {
    eventId: 'retired-event',
    instanceId: 'retired',
    step: 'settle-failed-reply',
    attempt: 1
  };
  const cancelled = expect.objectContaining({ kind: 'cancelled' });

  await expect(notes.abandonReply(reply, owner)).rejects.toThrow(cancelled);
  await expect(notes.failConversion(conversion, owner)).rejects.toThrow(cancelled);

  for (const receipt of [reply, conversion]) {
    const version = (await notes.message({ id: receipt.messageId })).versions.find(
      ({ id }) => id === receipt.versionId
    );

    expect(version?.status).toBe('pending');
  }
});

test('a moved source wakes a reply while a different attachment is still processing', async () => {
  const app = await createTestApp();

  onTestFinished(() => app.close());
  const notes = app.get(NotesService);
  const sources = app.get(SourcesService);
  const note = await notes.create({ title: 'Cell cycle' });
  const create = async (name: string) =>
    sources.create({
      name,
      projectId: null,
      bytes: new TextEncoder().encode(name)
    });
  const ready = await create('ready.txt');

  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: 'sources.ingestion' });

  expect(runs).toHaveLength(1);
  await control.result(runs[0]!.id);

  const release = Promise.withResolvers<void>();
  await using site = webSite.start().once('page', async () => {
    await release.promise;

    return { body: '<p>Second document</p>' };
  });
  const pending = await sources.addLink({ url: site.url.href, projectId: null });
  const suspended = firstValueFrom(
    app
      .get(WorkflowEvents)
      .events$.pipe(
        filter((event) => event.type === 'workflow-suspended' && event.workflow === 'notes.reply')
      )
  );

  try {
    const request = await notes.ask({
      noteId: note.id,
      expectedSelectionRevision: 0n,
      text: 'Compare the two documents.',
      intentKey: 'compare',
      sourceIds: [ready.id, pending.id]
    });
    const pause = await suspended;
    const project = await app.get(ProjectsService).create({ name: 'Other project' });

    await sources.setSourceProject({ id: ready.id, projectId: project.id });
    await expect(control.result(pause.id)).rejects.toMatchObject({
      cause: { name: 'invalid_input' }
    });
    await expect(notes.message({ id: request.messageId })).rejects.toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
    expect(await sources.currentExtraction({ id: pending.id })).toBeNull();
  } finally {
    release.resolve();
  }
});
