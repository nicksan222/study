import { defaultQuizSettings } from '@study/server/api';
import { assert, expect, test } from 'vite-plus/test';

import * as s from '#core/database/index';
import { eq } from '#core/database/index';

import { learningApp, openLearningApp, questions } from '../../../test/testing/learning-service.ts';
import type { QuizOrderingItemId } from '../../api/ids.ts';
import { orderingAnswerJsonSchema } from '../entities/quiz-answer.entity.ts';
import type { QuizAttemptCompleted } from '../entities/quiz-attempt.entity.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const decoder = new TextDecoder();

test('ordering attempts hide canonical order, restore permutations and grade exactly', async () => {
  const { app, learning, materials, write, foreignKeys } = await openLearningApp();
  const material = materials.create({
    title: 'Cycle',
    publish: true,
    content: {
      kind: 'quiz',
      questions: [
        {
          kind: 'ordering',
          prompt: 'Order the process.',
          explanation: 'First A, then B, then C. [1]',
          items: [{ text: 'A' }, { text: 'B' }, { text: 'C' }]
        },
        {
          kind: 'ordering',
          prompt: 'Another process.',
          explanation: 'X before Y.',
          items: [{ text: 'X' }, { text: 'Y' }]
        }
      ]
    }
  });
  const [canonical, other] = questions(materials.version({ id: material.version.id }));

  assert(
    canonical?.kind === 'ordering' && other?.kind === 'ordering',
    'expected ordering questions'
  );

  for (const format of ['aid_json', 'csv'] as const) {
    const text = decoder.decode(
      materials.exportMaterialVersion({ id: material.version.id, format }).bytes
    );

    expect(text).toContain('ordering');
    expect(text).toContain('A');
  }

  const correct = canonical.items.map((item) => item.id);
  const completedAttempts: QuizAttemptCompleted[] = [];

  for (const permutation of [
    correct,
    [correct[1]!, correct[0]!, correct[2]!],
    [...correct].reverse()
  ]) {
    const attempt = learning.startQuiz({
      versionId: material.version.id,
      configuration: {
        ...defaultQuizSettings,
        questionKind: 'ordering',
        questionCount: 1,
        shuffleChoices: false
      }
    });
    const question = attempt.questions[0]!;

    assert(question.kind === 'ordering', 'expected an ordering question');

    expect(question).not.toHaveProperty('explanation');
    expect(question).not.toHaveProperty('correctItemIds');
    expect(Object.keys(question.items[0]!).sort()).toStrictEqual(['id', 'text']);
    expect(learning.attempt({ attemptId: attempt.id }).questions).toStrictEqual(attempt.questions);

    for (const itemIds of [
      correct.slice(1),
      [correct[0]!, correct[1]!, other.items[0]!.id],
      [correct[0]!, correct[0]!, correct[2]!],
      [correct[0]!, correct[1]!, 9223372036854775807n as QuizOrderingItemId]
    ])
      expect(() =>
        learning.answerQuestion({
          attemptId: attempt.id,
          questionId: question.id,
          answer: { type: 'ordering', itemIds }
        })
      ).toThrow(invalid);

    expect(() =>
      learning.answerQuestion({
        attemptId: attempt.id,
        questionId: question.id,
        answer: { type: 'open', answer: 'A B C' }
      })
    ).toThrow(invalid);
    learning.answerQuestion({
      attemptId: attempt.id,
      questionId: question.id,
      answer: { type: 'ordering', itemIds: permutation }
    });
    expect(learning.attempt({ attemptId: attempt.id }).questions[0]!.answer).toStrictEqual({
      type: 'ordering',
      itemIds: permutation
    });
    expect(
      write((orm) =>
        orm
          .update(s.material_quiz_responses)
          .set({ answer: '{"type":"ordering","itemIds":["1","1"]}' })
          .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
          .run()
      )
    ).toThrow();
    const completed = learning.finishQuiz({ attemptId: attempt.id });

    expect(completed.scoring.complete).toBe(true);
    expect(completed.scoring.score).toBe(permutation === correct ? 1 : 0);
    const result = completed.questions[0]!;

    assert(result.kind === 'ordering', 'expected an ordering result');

    expect(result.correctItemIds).toStrictEqual(correct);
    expect(result.explanation).toBe(canonical.explanation);
    expect(
      write((orm) =>
        orm
          .update(s.material_quiz_responses)
          .set({ score: 0.5 })
          .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
          .run()
      )
    ).toThrow();
    expect(
      write((orm) =>
        orm
          .update(s.material_quiz_ordering_items)
          .set({ text: 'Changed' })
          .where(eq(s.material_quiz_ordering_items.question_id, question.id))
          .run()
      )
    ).toThrow();
    expect(foreignKeys()).toStrictEqual([]);
    completedAttempts.push(completed);
  }

  const reopened = await app.reopen();

  const after = learningApp(reopened);

  for (const attempt of completedAttempts) {
    const response = after.database.read((tx) =>
      tx.orm
        .select()
        .from(s.material_quiz_responses)
        .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
        .get()
    );

    expect(orderingAnswerJsonSchema.parse(response!.answer)).toStrictEqual(
      attempt.questions[0]!.answer
    );
  }

  expect(after.foreignKeys()).toStrictEqual([]);
});
