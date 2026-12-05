import { createBlock } from '@study/contracts';
import type { QuizAttemptId } from '@study/contracts';
import { afterEach, assert, beforeEach, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { MaterialsService } from '../materials/materials.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';

let app: TestApp;

beforeEach(async () => {
  app = await createTestApp();
});

afterEach(() => app.close());

test('a missing attempt is a typed not_found failure', async () => {
  await expect(
    app.client.learning.attempt({ attemptId: 999n as QuizAttemptId })
  ).rejects.toMatchObject({ kind: 'not_found' });
});

test('practice starts, reads and stops for a project', async () => {
  const project = app.get(ProjectsService).create({ name: 'Practice' });
  const pages = app.get(PagesService);
  const page = pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Document',
    document: {
      blocks: [
        createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: 'Source', marks: [] }] })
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

  pages.attachProject({ pageId: page.id, projectId: project.id });
  const learning = app.client.learning;
  const started = await learning.startPractice({
    projectId: project.id,
    inputs: [{ kind: 'page', versionId: page.version!.id }]
  });

  expect(started.slots).toHaveLength(2);
  expect((await learning.practice({ projectId: project.id })).epoch).toBe(started.epoch);
  expect((await learning.stopPractice({ projectId: project.id })).enabled).toBe(false);
});

test('ordering answers stay private until the quiz restores the committed sequence', async () => {
  const material = app.get(MaterialsService).create({
    title: 'Sequence',
    publish: true,
    content: {
      kind: 'quiz',
      questions: [
        {
          kind: 'ordering',
          prompt: 'Order',
          explanation: 'First A, then B.',
          items: [{ text: 'A' }, { text: 'B' }]
        }
      ]
    }
  });
  const learning = app.client.learning;
  const attempt = await learning.startQuiz({ versionId: material.version.id });
  const question = attempt.questions[0]!;

  assert(question.kind === 'ordering', 'expected an ordering question');

  expect(question).not.toHaveProperty('correctItemIds');
  const itemIds = question.items.map((item) => item.id).reverse();

  await learning.answerQuestion({
    attemptId: attempt.id,
    questionId: question.id,
    answer: { type: 'ordering', itemIds }
  });
  expect((await learning.attempt({ attemptId: attempt.id })).questions[0]!.answer).toStrictEqual({
    type: 'ordering',
    itemIds
  });
  const completed = (await learning.finishQuiz({ attemptId: attempt.id })).questions[0]!;

  assert(completed.kind === 'ordering', 'expected an ordering question');

  expect(completed.correctItemIds).toHaveLength(2);
});
