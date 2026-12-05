import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createBlock, materialVersionDetailSchema } from '@study/contracts';
import type {
  ContentInput,
  MaterialContentInput,
  MaterialGenerationInput,
  MaterialGenerationSnapshot,
  ProjectId
} from '@study/contracts';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../../test/testing/create-test-app.ts';
import type { TestApp } from '../../../test/testing/create-test-app.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { sql } from '../../core/database/index.ts';
import { OutboxDispatcher } from '../../core/outbox/outbox-dispatcher.service.ts';
import { stringify } from '../../core/workflows/schema-json.service.ts';
import { WorkflowControlService } from '../../core/workflows/workflow-control.service.ts';
import { NotesService } from '../../notes/notes.service.ts';
import { PagesService } from '../../pages/pages.service.ts';
import { ProjectsService } from '../../projects/projects.service.ts';
import { WorkflowsService } from '../../workflows/workflows.service.ts';
import {
  materialGenerationPrompt,
  materialRepairFeedback
} from '../decoders/generation-novelty.decoder.ts';
import { materialGenerationWorkflowName, MaterialsService } from '../materials.service.ts';
import { materialGenerationTask } from './support/material-generation-prompt.ts';

const apps: TestApp[] = [];

const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

const evidence = 'Mitosis produces two identical nuclei.';

const plan = { focus: ['How cells divide'] };

type Flashcards = Extract<MaterialContentInput, { kind: 'flashcards' }>;

type Quiz = Extract<MaterialContentInput, { kind: 'quiz' }>;

type QuizConfig = MaterialGenerationInput['quizConfig'];

const cards = (front: string): Flashcards => ({
  kind: 'flashcards',
  cards: [{ front, back: 'Two identical nuclei [1]' }]
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

/** Opens the application with a scripted model and requests material from one published Page or notebook. */
async function open(
  options: {
    kind?: 'flashcards' | 'quiz';
    from?: 'page' | 'note';
    autoTitle?: boolean;
    quizConfig?: QuizConfig;
    questionSpec?: MaterialGenerationInput['questionSpec'];
  } = {}
) {
  const model = new FakeModel();
  const prompts: string[] = [];
  const app = await createTestApp({
    clock: new TestClock(1_000_000),
    configure: (builder) => {
      overrideModels(builder, { medium: model });
    }
  });

  apps.push(app);

  const materials = app.get(MaterialsService);
  const project = app.get(ProjectsService).create({ name: 'Biology' });
  const input = options.from === 'note' ? noteInput(app, project.id) : pageInput(app, project.id);
  const request = materials.requestMaterialGeneration({
    projectId: project.id,
    title: 'Cell division',
    kind: options.kind ?? 'flashcards',
    inputs: [input],
    autoTitle: options.autoTitle,
    questionSpec: options.questionSpec,
    quizConfig: options.quizConfig
  });
  const history = materials.materialGenerationHistory({ requestId: request.id });
  const task = materialGenerationTask(request);

  return { model, prompts, app, materials, request, history, task };
}

function pageInput(app: TestApp, projectId: ProjectId): ContentInput {
  const pages = app.get(PagesService);
  const page = pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Biology',
    document: {
      blocks: [
        createBlock({
          type: 'paragraph',
          inlines: [{ type: 'text', text: evidence, marks: [] }]
        })
      ],
      meta
    }
  });

  pages.attachProject({ pageId: page.id, projectId });

  return { kind: 'page', versionId: page.version!.id };
}

function noteInput(app: TestApp, projectId: ProjectId): ContentInput {
  const notes = app.get(NotesService);
  const note = notes.create({ project: projectId, title: 'Biology notebook' });

  notes.saveBody({ noteId: note.id, text: evidence, expectedVersionId: null });

  return notes.captureStudyEvidence({ noteId: note.id, projectId });
}

type Opened = Awaited<ReturnType<typeof open>>;

/** Scripts the plan and a candidate written with optional repair feedback. */
function expectCandidate(
  { model, prompts, history, task }: Opened,
  content: Flashcards | Quiz,
  options: { feedback?: string; hold?: boolean; planned?: boolean; title?: string } = {}
) {
  if (options.planned !== false) {
    prompts.push(stringify({ kind: content.kind, request: task, history }));
    model.reply({ object: plan });
  }

  prompts.push(materialGenerationPrompt(task, plan, history, options.feedback));
  const answer = {
    object: options.title === undefined ? content : { title: options.title, content }
  };
  const called = Promise.withResolvers<void>();
  const aborted = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  if (options.hold) {
    model.reply(async ({ options: { abortSignal } }) => {
      called.resolve();

      return new Promise<typeof answer>((resolve, reject) => {
        function abort() {
          aborted.resolve();
          reject(abortSignal?.reason);
        }

        if (abortSignal?.aborted) {
          abort();

          return;
        }

        abortSignal?.addEventListener('abort', abort, { once: true });
        void release.promise.then(() => {
          abortSignal?.removeEventListener('abort', abort);
          resolve(answer);
        });
      });
    });
  } else {
    model.reply(answer);
  }

  return { called: called.promise, aborted: aborted.promise, release: release.resolve };
}

function expectReview(
  { model, prompts, history }: Opened,
  candidate: MaterialContentInput,
  duplicates: { index: number; reason: 'history_duplicate' | 'candidate_duplicate' }[] = []
) {
  prompts.push(stringify({ history, candidate }));
  model.reply({ object: { duplicates } });
}

function expectModelPrompts({ model, prompts }: Opened) {
  expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual(
    prompts.map((prompt) => expect.stringContaining(prompt))
  );
}

/** Dispatches pending events and waits for every generation run to settle. */
async function settle(app: TestApp) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: materialGenerationWorkflowName });

  return Promise.allSettled(runs.map((run) => control.result(run.id)));
}

function generation(
  materials: MaterialsService,
  request: { id: string }
): MaterialGenerationSnapshot {
  return materials.materialGeneration({ requestId: request.id, verifyOnly: true });
}

describe('MaterialGenerationWorkflow', () => {
  test('publishes a cited version for the request', async () => {
    const opened = await open();
    const { app, materials, request } = opened;
    const content = cards('What does mitosis produce?');

    expectCandidate(opened, content);
    expectReview(opened, content);

    const runs = await settle(app);
    const settled = generation(materials, request);

    expect(runs).toStrictEqual([{ status: 'fulfilled', value: String(settled.resultVersionId) }]);
    expect(settled).toMatchObject({ errorKind: null, cancelled: false });
    expect(app.get(WorkflowsService).agentProgress({ correlationId: request.id })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: 'completed',
          trace: expect.objectContaining({ purpose: 'publish' })
        })
      ])
    );

    const version = materials.version({ id: settled.resultVersionId! });

    expect(version).toStrictEqual(materialVersionDetailSchema.parse(version));
    expect(version.content).toMatchObject(content);
    expect(materials.citations({ id: version.id, limit: 10 }).items).toMatchObject([
      { quote: evidence }
    ]);
    expectModelPrompts(opened);
  });

  test('publishes a cited quiz', async () => {
    const questionSpec = { count: 1, kind: 'choice' } as const;
    const opened = await open({ kind: 'quiz', questionSpec });
    const { app, materials, request } = opened;
    const content: Quiz = {
      kind: 'quiz',
      questions: [
        {
          kind: 'single_choice',
          prompt: 'What does mitosis produce?',
          explanation: 'Two identical nuclei [1]',
          choices: [
            { text: 'Two identical nuclei', isCorrect: true },
            { text: 'Four distinct gametes', isCorrect: false }
          ]
        }
      ]
    };

    expectCandidate(opened, content);
    expectReview(opened, content);

    expect(await settle(app)).toMatchObject([{ status: 'fulfilled' }]);

    const settled = generation(materials, request);

    expect(settled.questionSpec).toStrictEqual(questionSpec);
    const version = materials.version({ id: settled.resultVersionId! });

    expect(version.content).toMatchObject(content);
    expect(materials.citations({ id: version.id, limit: 10 }).items).toMatchObject([
      { quote: evidence }
    ]);
    expectModelPrompts(opened);
  });

  test('publishes flashcards cited from a notebook', async () => {
    const opened = await open({ from: 'note' });
    const { app, materials, request } = opened;
    const content = cards('What does mitosis produce?');

    expectCandidate(opened, content);
    expectReview(opened, content);

    expect(await settle(app)).toMatchObject([{ status: 'fulfilled' }]);

    const version = materials.version({ id: generation(materials, request).resultVersionId! });

    expect(version.inputs).toStrictEqual(request.inputs);
    expect(materials.citations({ id: version.id, limit: 10 }).items).toMatchObject([
      { input: request.inputs[0], quote: evidence }
    ]);
    expectModelPrompts(opened);
  });

  test('resumes an interrupted candidate and publishes exactly one version and event', async () => {
    const opened = await open();
    const { app, request } = opened;
    const content = cards('What does mitosis produce?');
    const interrupted = expectCandidate(opened, content, { hold: true });

    await interrupted.called;
    expectCandidate(opened, content, { planned: false });
    expectReview(opened, content);

    const resumed = await app.reopen();

    apps.push(resumed);
    await interrupted.aborted;
    const control = resumed.get(WorkflowControlService);
    const runs = await control.list({ workflow: materialGenerationWorkflowName });

    expect(runs).toHaveLength(1);
    const result = await control.result(runs[0]!.id);

    const materials = resumed.get(MaterialsService);
    const version = materials.version({ id: generation(materials, request).resultVersionId! });

    expect(result).toBe(String(version.id));
    expect(materials.versions({ materialId: version.material_id, limit: 10 }).items).toHaveLength(
      1
    );
    expect(
      resumed.get(DatabaseService).read((tx) =>
        tx.orm.all(sql`SELECT event_id FROM workflow_events
        WHERE type = 'MaterialPublished' AND correlation_id = ${request.id}`)
      )
    ).toHaveLength(1);
    expectModelPrompts(opened);
  });

  test('stops without publishing when the request is cancelled mid-run', async () => {
    const opened = await open();
    const { app, materials, request } = opened;
    const candidate = expectCandidate(opened, cards('What does mitosis produce?'), { hold: true });
    const settling = settle(app);

    await candidate.called;
    const [run] = await app
      .get(WorkflowControlService)
      .list({ workflow: materialGenerationWorkflowName });
    const publication = {
      requestId: request.id,
      content: cards('What does mitosis produce?'),
      citations: [{ marker: 1n, input: request.inputs[0]!, blockOrdinal: 0, quote: evidence }]
    };
    const stale = { instanceId: run!.id, step: 'publish', attempt: 1 };
    const cancelled = expect.objectContaining({ kind: 'cancelled' });

    expect(() => materials.publishMaterialGeneration(publication, stale)).toThrow(cancelled);

    const progress = app.get(WorkflowsService).agentProgress({ correlationId: request.id });
    const root = progress.find((run) => run.trace?.purpose === 'material');

    expect(root).toMatchObject({ status: 'running', trace: { parentRunId: null } });
    expect(progress.filter((run) => run.trace?.parentRunId === root?.runId)).toMatchObject([
      { status: 'completed', trace: { purpose: 'history', attempt: 1 } },
      { status: 'completed', trace: { purpose: 'plan', attempt: 1 } },
      {
        status: 'running',
        trace: {
          kind: 'procedure',
          purpose: 'draft',
          attempt: 1,
          input: { truncated: false }
        }
      }
    ]);

    const draft = progress.find((run) => run.trace?.purpose === 'draft');

    expect(progress.find((run) => run.trace?.parentRunId === draft?.runId)).toMatchObject({
      status: 'running',
      trace: { kind: 'agent', purpose: 'flashcards' }
    });
    expect(JSON.parse(draft?.trace?.input?.text ?? 'null')).toEqual({ sources: 1, candidate: 1 });
    await materials.cancelMaterialGeneration({ requestId: request.id });
    const interrupted = { instanceId: run!.id, step: 'candidate-0', attempt: 1 };

    expect(() => materials.publishMaterialGeneration(publication, interrupted)).toThrow(cancelled);
    candidate.release();
    await settling;

    expect(generation(materials, request)).toMatchObject({
      cancelled: true,
      resultVersionId: null
    });
    expectModelPrompts(opened);
  });

  test('records a failed step and publishes after a retry', async () => {
    const opened = await open();
    const { app, materials, request } = opened;

    expectCandidate(opened, { kind: 'flashcards', cards: [{ front: 'Uncited', back: 'Nothing' }] });

    expect(await settle(app)).toMatchObject([{ status: 'rejected' }]);
    expect(generation(materials, request)).toMatchObject({
      errorKind: 'invalid_input',
      resultVersionId: null
    });

    const content = cards('What does mitosis produce?');

    expectCandidate(opened, content);
    expectReview(opened, content);
    materials.retryMaterialGeneration({ requestId: request.id, retryId: crypto.randomUUID() });
    await settle(app);

    expect(generation(materials, request).resultVersionId).not.toBeNull();
    expectModelPrompts(opened);
  });

  test('repairs a candidate the novelty review rejects', async () => {
    const opened = await open();
    const { app, materials, request } = opened;
    const repeated = cards('Name the result of mitosis');
    const fresh = cards('Why are mitotic nuclei identical?');
    const duplicates = [{ index: 0, reason: 'history_duplicate' as const }];

    expectCandidate(opened, repeated);
    expectReview(opened, repeated, duplicates);
    expectCandidate(opened, fresh, {
      planned: false,
      feedback: materialRepairFeedback(repeated, [], { duplicates })
    });
    expectReview(opened, fresh);

    await settle(app);
    const settled = generation(materials, request);

    expect(materials.version({ id: settled.resultVersionId! }).content).toMatchObject(fresh);
    expectModelPrompts(opened);
  });

  test('fails as not enough when every candidate repeats prior exercises', async () => {
    const opened = await open();
    const { app, materials, request } = opened;
    const repeated = cards('Name the result of mitosis');
    const duplicates = [{ index: 0, reason: 'history_duplicate' as const }];

    expectCandidate(opened, repeated);
    expectReview(opened, repeated, duplicates);
    expectCandidate(opened, repeated, {
      planned: false,
      feedback: materialRepairFeedback(repeated, [], { duplicates })
    });
    expectReview(opened, repeated, duplicates);

    expect(await settle(app)).toMatchObject([{ status: 'rejected' }]);
    expect(generation(materials, request)).toMatchObject({
      errorKind: 'not_enough',
      resultVersionId: null
    });
    expectModelPrompts(opened);
  });

  test('names the published material with the title written alongside it', async () => {
    const opened = await open({ autoTitle: true });
    const { app, materials, request } = opened;
    const content = cards('What does mitosis produce?');

    expectCandidate(opened, content, { title: 'Mitosis outcomes' });
    expectReview(opened, content);

    expect(await settle(app)).toMatchObject([{ status: 'fulfilled' }]);

    const settled = generation(materials, request);
    const version = materials.version({ id: settled.resultVersionId! });

    expect(settled.autoTitle).toBe(true);
    expect(materials.get({ id: version.material_id }).title).toBe('Mitosis outcomes');
    expectModelPrompts(opened);
  });

  test('fails as invalid input when a quiz breaks its requested settings', async () => {
    const quizConfig = {
      questionCount: 2,
      choiceCount: 2,
      questionKind: 'choice',
      difficulty: 'challenging'
    } as const;
    const opened = await open({ kind: 'quiz', autoTitle: true, quizConfig });
    const { app, materials, request } = opened;
    const single: Quiz = {
      kind: 'quiz',
      questions: [
        {
          kind: 'single_choice',
          prompt: 'What does mitosis produce?',
          explanation: 'Two identical nuclei [1]',
          choices: [
            { text: 'Two identical nuclei', isCorrect: true },
            { text: 'Four distinct gametes', isCorrect: false }
          ]
        }
      ]
    };

    expectCandidate(opened, single, { title: 'Mitosis' });

    expect(await settle(app)).toMatchObject([{ status: 'rejected' }]);
    expect(generation(materials, request)).toMatchObject({
      quizConfig,
      errorKind: 'invalid_input',
      resultVersionId: null
    });
    expectModelPrompts(opened);
  });
});
