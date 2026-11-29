import { defaultQuizSettings } from '@study/contracts';
import { test } from '@study/testing';

test.server.stable(
  'immediate feedback exposes the canonical review only for submitted questions',
  async ({ rpc: { call }, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const material = await call('materials.create', {
      title: 'Answer privacy',
      content: {
        kind: 'quiz',
        questions: [
          {
            kind: 'true_false',
            prompt: 'Two is prime.',
            isTrue: true,
            explanation: 'Two has two divisors.'
          },
          {
            kind: 'true_false',
            prompt: 'Four is prime.',
            isTrue: false,
            explanation: 'Four has three divisors.'
          }
        ]
      }
    });
    const attempt = await call('learning.startQuiz', {
      versionId: material.version.id,
      configuration: {
        ...defaultQuizSettings,
        feedbackTiming: 'immediate',
        shuffleChoices: false
      }
    });

    assert.deepEqual(attempt.results, []);
    const question = attempt.questions[0]!;

    assert.ok(question.kind === 'true_false');
    const answered = await call('learning.answerQuestion', {
      attemptId: attempt.id,
      questionId: question.id,
      answer: {
        type: 'choice',
        choiceIds: [question.choices.find((choice) => choice.text === 'false')!.id]
      }
    });

    assert.equal(answered.results?.length, 1);
    const result = answered.results![0]!;

    assert.equal(result.id, question.id);
    assert.equal(result.score, 0);
    assert.equal(result.explanation, 'Two has two divisors.');
    assert.ok(result.kind === 'true_false');
    assert.equal(result.choices.find((choice) => choice.isCorrect)?.text, 'true');
    assert.ok(!('explanation' in answered.questions[1]!));
    assert.deepEqual(await call('learning.attempt', { attemptId: attempt.id }), answered);
  }
);
