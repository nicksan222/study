import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createBlock } from '@study/server/api';
import type {
  ContentInput,
  MaterialContentInput,
  MaterialGenerationInput,
  MaterialGenerationSnapshot,
  ProjectId
} from '@study/server/api';
import { expect, onTestFinished } from 'vite-plus/test';

import { OutboxDispatcher } from '../../src/core/outbox/outbox-dispatcher.service.ts';
import { stringify } from '../../src/core/workflows/schema-json.service.ts';
import { WorkflowControlService } from '../../src/core/workflows/workflow-control.service.ts';
import { materialGenerationPrompt } from '../../src/materials/decoders/generation-novelty.decoder.ts';
import {
  materialGenerationWorkflowName,
  MaterialsService
} from '../../src/materials/materials.service.ts';
import { materialGenerationTask } from '../../src/materials/workflows/support/material-generation-prompt.ts';
import { NotesService } from '../../src/notes/notes.service.ts';
import { PagesService } from '../../src/pages/pages.service.ts';
import { ProjectsService } from '../../src/projects/projects.service.ts';
import { createTestApp, TestClock } from './create-test-app.ts';
import type { TestApp } from './create-test-app.ts';
import { createControlledOperation } from './support/controlled-operation.ts';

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

export const evidence = 'Mitosis produces two identical nuclei.';

const plan = { focus: ['How cells divide'] };

type Flashcards = Extract<MaterialContentInput, { kind: 'flashcards' }>;

export type Quiz = Extract<MaterialContentInput, { kind: 'quiz' }>;

type QuizConfig = MaterialGenerationInput['quizConfig'];

export const cards = (front: string): Flashcards => ({
  kind: 'flashcards',
  cards: [{ front, back: 'Two identical nuclei [1]' }]
});

/** Opens the application with a scripted model and requests material from one published Page or notebook. */
export async function open(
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

  onTestFinished(() => app.close());

  const materials = app.get(MaterialsService);
  const project = await app.get(ProjectsService).create({ name: 'Biology' });
  const input =
    options.from === 'note' ? await noteInput(app, project.id) : await pageInput(app, project.id);
  const request = await materials.requestMaterialGeneration({
    projectId: project.id,
    title: 'Cell division',
    kind: options.kind ?? 'flashcards',
    inputs: [input],
    autoTitle: options.autoTitle,
    questionSpec: options.questionSpec,
    quizConfig: options.quizConfig
  });
  const history = await materials.materialGenerationHistory({ requestId: request.id });
  const task = materialGenerationTask(request);

  return { model, prompts, app, materials, request, history, task };
}

async function pageInput(app: TestApp, projectId: ProjectId): Promise<ContentInput> {
  const pages = app.get(PagesService);
  const page = await pages.create({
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

  await pages.attachProject({ pageId: page.id, projectId });

  return { kind: 'page', versionId: page.version!.id };
}

async function noteInput(app: TestApp, projectId: ProjectId): Promise<ContentInput> {
  const notes = app.get(NotesService);
  const note = await notes.create({ project: projectId, title: 'Biology notebook' });

  await notes.saveBody({ noteId: note.id, text: evidence, expectedVersionId: null });

  return notes.captureStudyEvidence({ noteId: note.id, projectId });
}

type Opened = Awaited<ReturnType<typeof open>>;

/** Scripts the plan and a candidate written with optional repair feedback. */
export function expectCandidate(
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
  const candidate = createControlledOperation(() => answer, { hold: options.hold });

  model.reply(
    options.hold ? ({ options: { abortSignal } }) => candidate.run(undefined, abortSignal) : answer
  );

  return candidate;
}

export function expectReview(
  { model, prompts, history }: Opened,
  candidate: MaterialContentInput,
  duplicates: { index: number; reason: 'history_duplicate' | 'candidate_duplicate' }[] = []
) {
  prompts.push(stringify({ history, candidate }));
  model.reply({ object: { duplicates } });
}

export function expectModelPrompts({ model, prompts }: Opened) {
  expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual(
    prompts.map((prompt) => expect.stringContaining(prompt))
  );
}

/** Dispatches pending events and waits for every generation run to settle. */
export async function settle(app: TestApp) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: materialGenerationWorkflowName });

  return Promise.allSettled(runs.map((run) => control.result(run.id)));
}

export async function generation(
  materials: MaterialsService,
  request: { id: string }
): Promise<MaterialGenerationSnapshot> {
  return materials.materialGeneration({ requestId: request.id, verifyOnly: true });
}
