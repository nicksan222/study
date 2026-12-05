import { WorkflowEvents } from '@nestjs/workflows';
import { executionIdSchema, StudyError } from '@study/contracts';
import { createAiMock } from '@study/testing';
import { filter, firstValueFrom } from 'rxjs';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { createTestApp } from '../../../test/testing/create-test-app.ts';
import { AGENT_INVOCATIONS } from '../../core/ai/agent-invocations.tokens.ts';
import { OutboxDispatcher } from '../../core/outbox/outbox-dispatcher.service.ts';
import { AgentProgressService } from '../../core/workflows/agent-progress.service.ts';
import { WorkflowControlService } from '../../core/workflows/workflow-control.service.ts';
import { ProjectsService } from '../../projects/projects.service.ts';
import { SourcesService } from '../../sources/sources.service.ts';
import { AssistantAgent } from '../agents/assistant.agent.ts';
import { NotesService } from '../notes.service.ts';

test('an assistant question publishes one reply and leaves readable progress', async () => {
  const ai = createAiMock();
  const app = await createTestApp({
    overrides: [{ provide: AGENT_INVOCATIONS, useValue: ai.runtime }]
  });

  onTestFinished(() => app.close());
  const notes = app.get(NotesService);
  const control = app.get(WorkflowControlService);
  const progress = app.get(AgentProgressService);
  const chat = notes.newAssistantNote({ key: 'biology' });
  const question = 'What does mitosis produce?';
  const answer = 'Two genetically identical daughter cells.';

  ai.next(app.get(AssistantAgent), {
    input: { messages: [{ role: 'user', content: question }] },
    output: answer
  });

  const request = await notes.assistantAsk({ noteId: chat.id, text: question, intentKey: 'one' });

  await app.get(OutboxDispatcher).dispatch();
  const runs = await control.list({ workflow: 'notes.reply' });

  expect(runs).toHaveLength(1);
  const run = runs[0]!;

  await expect(control.result(run.id)).resolves.toBe(String(request.versionId));
  expect(notes.thread({ noteId: chat.id, limit: 10 }).items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: request.messageId,
        versions: [expect.objectContaining({ status: 'complete', text: answer })]
      })
    ])
  );
  expect(progress.snapshot({ executionId: executionIdSchema.parse(run.id) })).toMatchObject([
    { status: 'completed', text: answer }
  ]);

  await app.get(OutboxDispatcher).dispatch();
  expect(await control.list({ workflow: 'notes.reply' })).toHaveLength(1);
  ai.verify();
});

test('a suspended reply retries after a committed configuration change', async () => {
  const ai = createAiMock();
  const app = await createTestApp({ ai: ai.runtime });

  onTestFinished(() => app.close());
  const notes = app.get(NotesService);
  const control = app.get(WorkflowControlService);
  const chat = notes.newAssistantNote({ key: 'configure' });
  const question = 'What stores DNA?';
  const input = { messages: [{ role: 'user' as const, content: question }] };

  ai.failNext(app.get(AssistantAgent), {
    input,
    error: new StudyError('config', 'Select a model')
  });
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

  expect(notes.message({ id: request.messageId }).versions[0]?.status).toBe('pending');
  ai.next(app.get(AssistantAgent), { input, output: 'The nucleus.' });
  const preferences = await app.client.settings.appSettings({});

  await app.client.settings.saveAppSettings({ ...preferences, zoomPercent: 110 });
  await expect(control.result(id)).resolves.toBe(String(request.versionId));
  expect(notes.message({ id: request.messageId }).versions).toMatchObject([
    { id: request.versionId, status: 'complete', text: 'The nucleus.' }
  ]);
  ai.verify();
});

test('a stale settlement cannot discard a pending reply or mark a conversion failed', async () => {
  const app = await createTestApp();

  onTestFinished(() => app.close());
  const notes = app.get(NotesService);
  const note = notes.create({ title: 'Cell cycle' });
  const reply = notes.ask({
    noteId: note.id,
    expectedSelectionRevision: 0n,
    text: 'What divides during mitosis?',
    intentKey: 'mitosis'
  });
  const posted = notes.postMessage({
    noteId: note.id,
    text: 'Cell cycle\nMitosis',
    requestReply: false
  });
  const conversion = notes.convertMessage({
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

  expect(() => notes.abandonReply(reply, owner)).toThrow(cancelled);
  expect(() => notes.failConversion(conversion, owner)).toThrow(cancelled);

  for (const receipt of [reply, conversion]) {
    const version = notes
      .message({ id: receipt.messageId })
      .versions.find(({ id }) => id === receipt.versionId);

    expect(version?.status).toBe('pending');
  }
});

test('a moved source wakes a reply while a different attachment is still processing', async () => {
  const app = await createTestApp();

  onTestFinished(() => app.close());
  const notes = app.get(NotesService);
  const sources = app.get(SourcesService);
  const note = notes.create({ title: 'Cell cycle' });
  const create = (name: string) =>
    sources.create({
      name,
      projectId: null,
      bytes: new TextEncoder().encode(name)
    });
  const ready = create('ready.txt');

  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: 'sources.ingestion' });

  expect(runs).toHaveLength(1);
  await control.result(runs[0]!.id);

  const release = Promise.withResolvers<void>();
  await using site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async () => {
      await release.promise;

      return new Response('Second document', { headers: { 'content-type': 'text/plain' } });
    }
  });
  const pending = sources.addLink({ url: site.url.href, projectId: null });
  const suspended = firstValueFrom(
    app
      .get(WorkflowEvents)
      .events$.pipe(
        filter((event) => event.type === 'workflow-suspended' && event.workflow === 'notes.reply')
      )
  );

  try {
    const request = notes.ask({
      noteId: note.id,
      expectedSelectionRevision: 0n,
      text: 'Compare the two documents.',
      intentKey: 'compare',
      sourceIds: [ready.id, pending.id]
    });
    const pause = await suspended;
    const project = app.get(ProjectsService).create({ name: 'Other project' });

    sources.setSourceProject({ id: ready.id, projectId: project.id });
    await expect(control.result(pause.id)).rejects.toMatchObject({
      cause: { name: 'invalid_input' }
    });
    expect(() => notes.message({ id: request.messageId })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
    expect(sources.currentExtraction({ id: pending.id })).toBeNull();
  } finally {
    release.resolve();
  }
});
