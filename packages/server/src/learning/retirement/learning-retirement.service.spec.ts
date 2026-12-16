import type { MaterialContentInput } from '@study/server/api';
import { assert, expect, test } from 'vite-plus/test';

import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { openLearningApp } from '../../../test/testing/learning-service.ts';

const quiz = {
  kind: 'quiz',
  questions: [
    {
      kind: 'open',
      prompt: 'What carries energy?',
      explanation: 'ATP transports chemical energy.',
      referenceAnswer: 'ATP'
    }
  ]
} satisfies MaterialContentInput;

test('material pruning includes attempts on the selected versions through the Learning participant', async () => {
  const { app, learning, materials } = await openLearningApp();
  const material = await materials.create({ title: 'Cell energy', content: quiz, publish: true });
  const latest = await materials.createVersion({
    materialId: material.id,
    content: quiz,
    publish: true
  });
  const scope = { materialId: material.id, policy: { keepLatest: 1 } };
  const initial = await app.client.materials.previewHistoryPrune(scope);
  const oldAttempt = await learning.startQuiz({ versionId: material.version.id });
  const keptAttempt = await learning.startQuiz({ versionId: latest.id });
  const operationId = crypto.randomUUID();

  await expect(
    app.client.materials.requestHistoryPrune({
      ...scope,
      operationId,
      token: initial.token,
      candidateIds: initial.candidateIds
    })
  ).rejects.toMatchObject({ kind: 'invalid_input' });

  const preview = await app.client.materials.previewHistoryPrune(scope);

  expect(preview.candidateIds).toEqual([material.version.id]);
  await app.client.materials.requestHistoryPrune({
    ...scope,
    operationId,
    token: preview.token,
    candidateIds: preview.candidateIds
  });
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const [run] = await control.list({ workflow: 'materials.history' });

  assert(run, 'missing material history workflow');
  await control.result(run.id);

  await expect(learning.attempt({ attemptId: oldAttempt.id })).rejects.toThrow(
    expect.objectContaining({ kind: 'not_found' })
  );
  expect((await learning.attempt({ attemptId: keptAttempt.id })).id).toBe(keptAttempt.id);
});
