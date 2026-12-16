import { expect, test } from 'vite-plus/test';

import {
  cards,
  expectCandidate,
  expectModelPrompts,
  expectReview,
  generation,
  open,
  settle,
  evidence
} from '../../../test/testing/material-generation.ts';
import type { Quiz } from '../../../test/testing/material-generation.ts';
import { WorkflowsService } from '../../workflows/workflows.service.ts';
import { materialVersionDetailSchema } from '../entities/material.entity.ts';

const singleChoiceQuiz: Quiz = {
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

test('publishes a cited version for the request', async () => {
  const opened = await open();
  const { app, materials, request } = opened;
  const content = cards('What does mitosis produce?');

  expectCandidate(opened, content);
  expectReview(opened, content);

  const runs = await settle(app);
  const settled = await generation(materials, request);

  expect(runs).toStrictEqual([{ status: 'fulfilled', value: String(settled.resultVersionId) }]);
  expect(settled).toMatchObject({ errorKind: null, cancelled: false });
  expect(await app.get(WorkflowsService).agentProgress({ correlationId: request.id })).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        status: 'completed',
        trace: expect.objectContaining({ purpose: 'publish' })
      })
    ])
  );

  const version = await materials.version({ id: settled.resultVersionId! });

  expect(version).toStrictEqual(materialVersionDetailSchema.parse(version));
  expect(version.content).toMatchObject(content);
  expect((await materials.citations({ id: version.id, limit: 10 })).items).toMatchObject([
    { quote: evidence }
  ]);
  expectModelPrompts(opened);
});

test('publishes a cited quiz', async () => {
  const questionSpec = { count: 1, kind: 'choice' } as const;
  const opened = await open({ kind: 'quiz', questionSpec });
  const { app, materials, request } = opened;

  expectCandidate(opened, singleChoiceQuiz);
  expectReview(opened, singleChoiceQuiz);

  expect(await settle(app)).toMatchObject([{ status: 'fulfilled' }]);

  const settled = await generation(materials, request);

  expect(settled.questionSpec).toStrictEqual(questionSpec);
  const version = await materials.version({ id: settled.resultVersionId! });

  expect(version.content).toMatchObject(singleChoiceQuiz);
  expect((await materials.citations({ id: version.id, limit: 10 })).items).toMatchObject([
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

  const version = await materials.version({
    id: (await generation(materials, request)).resultVersionId!
  });

  expect(version.inputs).toStrictEqual(request.inputs);
  expect((await materials.citations({ id: version.id, limit: 10 })).items).toMatchObject([
    { input: request.inputs[0], quote: evidence }
  ]);
  expectModelPrompts(opened);
});

test('names the published material with the title written alongside it', async () => {
  const opened = await open({ autoTitle: true });
  const { app, materials, request } = opened;
  const content = cards('What does mitosis produce?');

  expectCandidate(opened, content, { title: 'Mitosis outcomes' });
  expectReview(opened, content);

  expect(await settle(app)).toMatchObject([{ status: 'fulfilled' }]);

  const settled = await generation(materials, request);
  const version = await materials.version({ id: settled.resultVersionId! });

  expect(settled.autoTitle).toBe(true);
  expect((await materials.get({ id: version.material_id })).title).toBe('Mitosis outcomes');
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

  expectCandidate(opened, singleChoiceQuiz, { title: 'Mitosis' });

  expect(await settle(app)).toMatchObject([{ status: 'rejected' }]);
  expect(await generation(materials, request)).toMatchObject({
    quizConfig,
    errorKind: 'invalid_input',
    resultVersionId: null
  });
  expectModelPrompts(opened);
});
