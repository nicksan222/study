/** @file Exercises learning contracts through native HTTP RPC and isolated SQLite. */

import { plainBlock, quizAttemptIdSchema } from '@study/contracts';
import { test } from '@study/testing';
import { Option } from 'effect';

test.server.stable(
  'native learning RPC maps missing attempts to typed failures',
  async ({ rpc, expect }) => {
    const attemptId = quizAttemptIdSchema.make(999n);

    await expect(rpc.call('learning.attempt', { attemptId })).rejects.toMatchObject({
      kind: 'not_found'
    });
    expect(await rpc.call('learning.findAttempt', { attemptId })).toEqual(Option.none());
  }
);

test.server.stable(
  'native practice RPC starts, reads, and stops project practice',
  async ({ rpc, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const project = await rpc.call('projects.createProject', { name: 'Practice RPC' });
    const doc = await rpc.call('pages.create', {
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      projectId: project.id,
      title: 'Document',
      document: {
        blocks: [plainBlock('paragraph', 'Source', { type: 'authored' })],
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

    assert.ok(doc.version);
    const started = await rpc.call('learning.startPractice', {
      projectId: project.id,
      inputs: [{ kind: 'page', versionId: doc.version.id }]
    });

    assert.strictEqual(started.slots.length, 2);
    assert.strictEqual(
      (await rpc.call('learning.practice', { projectId: project.id })).epoch,
      started.epoch
    );
    assert.ok(!(await rpc.call('learning.stopPractice', { projectId: project.id })).enabled);
  }
);

test.server.stable(
  'native ordering RPC keeps answers private and restores the committed sequence',
  async ({ rpc, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const material = await rpc.call('materials.create', {
      title: 'RPC sequence',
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
    const attempt = await rpc.call('learning.startQuiz', { versionId: material.version.id });
    const question = attempt.questions[0]!;

    assert.ok(question.kind === 'ordering');
    assert.ok(!('correctItemIds' in question));
    const itemIds = question.items.map((item) => item.id).reverse();

    await rpc.call('learning.answerQuestion', {
      attemptId: attempt.id,
      questionId: question.id,
      answer: { type: 'ordering', itemIds }
    });
    const saved = await rpc.call('learning.attempt', { attemptId: attempt.id });

    assert.deepEqual(saved.questions[0]!.answer, { type: 'ordering', itemIds });
    const completed = await rpc.call('learning.finishQuiz', { attemptId: attempt.id });

    assert.ok(completed.questions[0]!.kind === 'ordering');
    assert.equal(completed.questions[0]!.correctItemIds.length, 2);
  }
);
