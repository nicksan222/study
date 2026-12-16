import { FakeModel, overrideModels, providerError } from '@nestjs/ai/testing';
import type { Type } from '@nestjs/common';
import { createBlock, Language } from '@study/server/api';
import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterEach, assert, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import * as s from '#core/database/index';
import { sql } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { OutboxService } from '#core/outbox/outbox.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import type { WorkflowEvent } from '../../../api/events.ts';
import type { ContentInput } from '../../../api/inputs.ts';
import { MaterialsService } from '../../../materials/materials.service.ts';
import { PagesService } from '../../../pages/pages.service.ts';
import { ProjectsService } from '../../../projects/projects.service.ts';
import { SettingsService } from '../../../settings/settings.service.ts';
import { LearningService } from '../../learning.service.ts';
import { PracticeFailureWorkflow } from './practice-failure.workflow.ts';
import { PracticePublicationWorkflow } from './practice-publication.workflow.ts';
import { PracticeSlotWorkflow } from './practice-slot.workflow.ts';

/** A model provider that holds every call until the test fails it as signed out. */
function heldModel() {
  const waiting: ((error: Error) => void)[] = [];
  const arrivals: (() => void)[] = [];
  const model = new FakeModel(
    () =>
      new Promise((_resolve, reject) => {
        waiting.push(reject);
        arrivals.shift()?.();
      })
  );

  return {
    model,
    /** Settles once `count` model calls are waiting. */
    async waiting(count: number): Promise<void> {
      while (waiting.length < count) await new Promise<void>((resolve) => arrivals.push(resolve));
    },
    signOut(): void {
      for (const reject of waiting.splice(0)) reject(providerError(401, { message: 'Signed out' }));
    }
  };
}

const models: ReturnType<typeof heldModel>[] = [];

const apps: TestApp[] = [];

afterEach(async () => {
  for (const model of models.splice(0)) model.signOut();

  await Promise.all(apps.splice(0).map((app) => app.close()));
});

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

const invalid = expect.objectContaining({ kind: 'invalid_input' });

type EventOf<T extends WorkflowEvent['type']> = Extract<WorkflowEvent, { type: T }>;

async function open() {
  const model = heldModel();
  const app = await createTestApp({
    clock: new TestClock(1_000_000_000),
    configure: (builder) => {
      overrideModels(builder, { medium: model.model });
    }
  });

  models.push(model);
  apps.push(app);
  const database = app.get(DatabaseService);
  const outbox = app.get(OutboxService);
  const control = app.get(WorkflowControlService);
  const learning = app.get(LearningService);
  const project = await app.get(ProjectsService).create({ name: 'Practice' });
  const pages = app.get(PagesService);
  const page = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Document',
    document: {
      blocks: [
        createBlock({
          type: 'paragraph',
          inlines: [{ type: 'text', text: 'Practice source', marks: [] }]
        })
      ],
      meta
    }
  });

  await pages.attachProject({ pageId: page.id, projectId: project.id });
  const inputs: ContentInput[] = [{ kind: 'page', versionId: page.version!.id }];
  const rows = async () =>
    database.read(async (tx) =>
      tx.orm
        .select()
        .from(s.workflowEvents)
        .orderBy(sql`rowid`)
        .all()
    );
  /** The stored, encoded form of `event`, as a workflow receives it. */
  const encoded = async (event: WorkflowEvent): Promise<unknown> => {
    const row = (await rows()).find(
      (stored) => outbox.decode(stored.payload).eventId === event.eventId
    );

    assert(row, `no stored ${event.type} event`);

    return JSON.parse(row.payload);
  };

  return {
    app,
    model,
    control,
    project,
    inputs,
    learning,
    materials: app.get(MaterialsService),
    /** Committed events of `type`, in commit order. */
    async events<T extends WorkflowEvent['type']>(type: T): Promise<EventOf<T>[]> {
      return (await rows())
        .filter((row) => row.type === type)
        .map((row) => outbox.decode(row.payload) as EventOf<T>);
    },
    /** The result of the `workflow` run the dispatcher started for `event`. */
    async settled(workflow: string, event: WorkflowEvent): Promise<unknown> {
      await app.get(OutboxDispatcher).dispatch();
      const run = (await control.list({ workflow })).find(
        (instance) => (instance.input as { event: WorkflowEvent }).event.eventId === event.eventId
      );

      assert(run, `no ${workflow} run for ${event.eventId}`);

      return control.result(run.id);
    },
    /** Runs `workflow` again for `event` under its own id. */
    async replay<W>(workflow: Type<W>, event: WorkflowEvent, id: string) {
      await control.start(workflow, { event: await encoded(event) } as never, { id });

      return control.result(id);
    },
    async slots() {
      return (await learning.practice({ projectId: project.id })).slots;
    },
    async count(table: typeof s.material_generation_requests | typeof s.material_quiz_attempts) {
      return (await database.read(async (tx) => tx.orm.select().from(table).all())).length;
    }
  };
}

describe('practice workflows', () => {
  test('request one generation per attempt and record only current failures', async () => {
    const host = await open();

    await host.learning.startPractice({ projectId: host.project.id, inputs: host.inputs });
    await host.model.waiting(2);
    const [first] = await host.events('PracticeSlotRequested');

    assert(first, 'no slot request');
    expect(await host.count(s.material_generation_requests)).toBe(2);
    expect(await host.events('MaterialGenerationRequested')).toHaveLength(2);

    // A replayed request reuses the captured generation even after the language changes.
    const settings = host.app.get(SettingsService);

    await settings.saveAppSettings({
      ...(await settings.appSettings()),
      language: Language.ITALIAN
    });
    expect(await host.replay(PracticeSlotWorkflow, first, 'replay')).toBe(true);
    expect(await host.count(s.material_generation_requests)).toBe(2);
    expect(await host.events('MaterialGenerationRequested')).toHaveLength(2);

    // A signed-out provider fails both generations; each slot records the failure kind.
    host.model.signOut();

    for (const event of await host.events('MaterialGenerationRequested'))
      await expect(host.settled('materials.generation', event)).rejects.toBeDefined();

    for (const failure of await host.events('MaterialGenerationFailed'))
      expect(await host.settled('learning.practice-failure', failure)).toBe(true);

    expect((await host.slots()).map((slot) => [slot.status, slot.failureKind])).toStrictEqual([
      ['failed', 'auth'],
      ['failed', 'auth']
    ]);

    // A retry starts the next attempt once; the earlier failure is cleared.
    const failed = (await host.slots()).find((slot) => slot.slotId === first.slotId)!;

    expect(await host.learning.retryPracticeQuestion({ slotId: failed.slotId })).toMatchObject({
      slotId: failed.slotId,
      ordinal: failed.ordinal,
      kind: failed.kind,
      inputs: failed.inputs,
      status: 'pending'
    });
    await host.learning.retryPracticeQuestion({ slotId: failed.slotId });
    const staleFailure = (await host.events('MaterialGenerationFailed')).find(
      (event) => event.requestId === failed.slotId
    )!;

    expect(await host.replay(PracticeFailureWorkflow, staleFailure, 'stale-failure')).toBe(false);
    const requests = (await host.events('PracticeSlotRequested')).filter(
      (event) => event.slotId === failed.slotId
    );

    expect(requests.map((event) => event.generationAttempt)).toStrictEqual([0, 1]);
    expect(await host.settled('learning.practice-slot', requests[1]!)).toBe(true);
    expect(await host.events('MaterialGenerationRequested')).toHaveLength(3);
    expect(await host.count(s.material_generation_requests)).toBe(2);
  });

  test('attach published questions to their slot and ignore manual publications', async () => {
    const host = await open();

    await host.learning.startPractice({ projectId: host.project.id, inputs: host.inputs });
    await host.model.waiting(2);
    const [first] = await host.events('PracticeSlotRequested');

    assert(first, 'no slot request');

    // Supply the completed question under the held generation's live step lease.
    const generation = (await host.control.list({ workflow: 'materials.generation' })).find(
      (run) => (run.input as { event: WorkflowEvent }).event.correlationId === first.slotId
    );

    assert(generation, 'no material generation for the slot');
    const step = (await host.control.status(generation.id)).journal.find(
      (entry) => entry.status === 'pending'
    );

    assert(step, 'no active generation step');
    const owner = { instanceId: generation.id, step: step.name, attempt: step.attempts };
    const versionId = await host.materials.publishMaterialGeneration(
      {
        requestId: first.slotId,
        generationEventId: (generation.input as { event: WorkflowEvent }).event.eventId,
        content: {
          kind: 'quiz',
          questions: [
            {
              kind: 'single_choice',
              prompt: 'Q',
              explanation: 'E',
              choices: [
                { text: 'A', isCorrect: true },
                { text: 'B', isCorrect: false }
              ]
            }
          ]
        },
        citations: [
          { marker: 1n, input: host.inputs[0]!, blockOrdinal: 0, quote: 'Practice source' }
        ]
      },
      owner
    );
    const publication = (await host.events('MaterialPublished')).find(
      (event) => event.materialVersionId === versionId
    )!;

    expect(await host.settled('learning.practice-publication', publication)).toBe(true);
    expect(await host.replay(PracticePublicationWorkflow, publication, 'publish-again')).toBe(true);

    const ready = (await host.slots()).find((slot) => slot.slotId === first.slotId)!;

    expect(ready).toMatchObject({ status: 'ready', versionId });
    const attempt = await host.learning.attempt({ attemptId: ready.attemptId! });

    expect(attempt.practiceSlotId).toBe(ready.slotId);
    const question = attempt.questions[0]!;

    assert('choices' in question, 'expected a choice question');

    const choice = (index: number) => ({
      type: 'choice' as const,
      choiceIds: [question.choices[index]!.id]
    });
    const answer = async (index: number) =>
      host.learning.answerPracticeQuestion({ slotId: ready.slotId, answer: choice(index) });

    await expect(
      host.learning.answerQuestion({
        attemptId: ready.attemptId!,
        questionId: question.id,
        answer: choice(0)
      })
    ).rejects.toThrow(invalid);
    await answer(0);
    await answer(0);
    await expect(answer(1)).rejects.toThrow(invalid);
    expect(await host.count(s.material_quiz_attempts)).toBe(1);
    expect(await host.events('PracticeSlotRequested')).toHaveLength(3);

    await host.learning.finishQuiz({ attemptId: ready.attemptId! });
    await host.learning.stopPractice({ projectId: host.project.id });
    await host.learning.startPractice({ projectId: host.project.id, inputs: host.inputs });
    expect(await answer(0)).toMatchObject({ status: 'completed', id: ready.attemptId });
    await expect(answer(1)).rejects.toThrow(invalid);

    const manual = await host.materials.create({
      projectId: host.project.id,
      title: 'Manual cards',
      content: { kind: 'flashcards', cards: [{ front: 'Front', back: 'Back' }] },
      publish: true
    });
    const manualEvent = (await host.events('MaterialPublished')).find(
      (event) => event.materialId === manual.id
    )!;

    expect(await host.settled('learning.practice-publication', manualEvent)).toBe(false);
  });
});
