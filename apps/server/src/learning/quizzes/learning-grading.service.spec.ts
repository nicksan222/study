import { defaultQuizSettings } from '@study/contracts';
import type { QuizChoiceId } from '@study/contracts';
import { assert, expect, test } from 'vite-plus/test';

import { openLearningApp, questions } from '../../../test/testing/learning-service.ts';
import * as s from '../../core/database/index.ts';
import { eq } from '../../core/database/index.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const decoder = new TextDecoder();

const explanation = 'ATP is an energy carrier.';

for (const truth of [true, false])
  for (const feedbackTiming of ['end', 'immediate'] as const)
    test(`${truth ? 'true' : 'false'} statements with ${feedbackTiming} feedback validate, resume and review both verdicts`, async () => {
      const { learning, materials } = await openLearningApp();
      const material = materials.create({
        title: 'Energy',
        publish: true,
        content: {
          kind: 'quiz',
          questions: [
            {
              kind: 'true_false',
              prompt: truth ? 'ATP carries energy.' : 'DNA is the immediate energy carrier.',
              isTrue: truth,
              explanation
            },
            {
              kind: 'open',
              prompt: 'Explain ATP',
              referenceAnswer: 'Energy',
              explanation: 'Energy'
            }
          ]
        }
      });

      for (const format of ['aid_json', 'csv'] as const)
        expect(
          decoder.decode(materials.exportMaterialVersion({ id: material.version.id, format }).bytes)
        ).toContain('true_false');

      for (const correct of [true, false]) {
        const attempt = learning.startQuiz({
          versionId: material.version.id,
          configuration: { ...defaultQuizSettings, questionKind: 'true_false', feedbackTiming }
        });

        expect(attempt.questions).toHaveLength(1);
        const question = attempt.questions[0]!;

        assert(question.kind === 'true_false', 'expected a statement');

        expect(question).not.toHaveProperty('explanation');
        expect(question).not.toHaveProperty('score');
        expect(question.choices.every((choice) => !('isCorrect' in choice))).toBe(true);
        expect(attempt.results).toStrictEqual([]);

        for (const answer of [
          { type: 'open' as const, answer: 'true' },
          {
            type: 'choice' as const,
            choiceIds: [question.choices[0]!.id, question.choices[0]!.id]
          },
          { type: 'choice' as const, choiceIds: question.choices.map((choice) => choice.id) },
          { type: 'choice' as const, choiceIds: [999999n as QuizChoiceId] }
        ])
          expect(() =>
            learning.answerQuestion({ attemptId: attempt.id, questionId: question.id, answer })
          ).toThrow(invalid);

        const choiceIds = [
          question.choices.find((choice) => choice.text === (correct === truth ? 'true' : 'false'))!
            .id
        ];
        const saved = learning.answerQuestion({
          attemptId: attempt.id,
          questionId: question.id,
          answer: { type: 'choice', choiceIds }
        });

        expect(
          saved.results?.map((result) => ({
            score: result.score,
            text: result.feedback,
            explanation: result.explanation
          }))
        ).toStrictEqual(
          feedbackTiming === 'immediate'
            ? [{ score: Number(correct), text: null, explanation }]
            : []
        );
        const resumed = learning.attempt({ attemptId: attempt.id });

        expect(resumed).toStrictEqual(saved);
        expect(resumed.questions[0]?.answer).toStrictEqual({ type: 'choice', choiceIds });
        const finished = learning.finishQuiz({ attemptId: attempt.id });

        expect(finished.scoring.score).toBe(Number(correct));
        const result = finished.questions[0]!;

        assert(result.kind === 'true_false', 'expected a statement result');

        expect(result.choices.find((choice) => choice.isCorrect)?.text).toBe(
          truth ? 'true' : 'false'
        );
        expect(result.explanation).toBe(explanation);
        expect(learning.attempt({ attemptId: attempt.id })).toStrictEqual(finished);
        expect(
          learning
            .attempts({ materialId: material.id, limit: 50 })
            .items.some(
              (item) => item.attempt.id === attempt.id && item.attempt.status === 'completed'
            )
        ).toBe(true);
        expect(learning.materialProgress({ materialIds: [material.id] })).toStrictEqual([
          {
            materialId: material.id,
            items: 2,
            lastAttempt: { correct: Number(correct), total: 1 },
            dueCards: 0
          }
        ]);
      }
    });

test('blank recall persists, hides answers, filters kinds and settles a grade after completion', async () => {
  const { database, learning, materials, write, foreignKeys, submitted } = await openLearningApp();
  const material = materials.create({
    title: 'Cell recall',
    publish: true,
    content: {
      kind: 'quiz',
      questions: [
        {
          kind: 'fill_blank',
          prompt: 'In cell_model, the powerhouse is the ____.',
          referenceAnswer: 'mitochondrion',
          explanation: 'It produces ATP.'
        },
        {
          kind: 'open',
          prompt: 'Explain ATP.',
          referenceAnswer: 'Energy carrier',
          explanation: 'It carries energy.'
        }
      ]
    }
  });
  const blank = questions(materials.version({ id: material.version.id }))[0];

  expect(blank).toMatchObject({ kind: 'fill_blank', referenceAnswer: 'mitochondrion' });
  const configuration = { ...defaultQuizSettings, questionKind: 'fill_blank' as const };
  const attempt = learning.startQuiz({ versionId: material.version.id, configuration });

  expect(attempt.questions).toHaveLength(1);
  const question = attempt.questions[0]!;

  expect(question.kind).toBe('fill_blank');
  expect(question).not.toHaveProperty('referenceAnswer');
  expect(question).not.toHaveProperty('explanation');
  expect(() =>
    learning.answerQuestion({
      attemptId: attempt.id,
      questionId: question.id,
      answer: { type: 'choice', choiceIds: [] }
    })
  ).toThrow(invalid);
  learning.answerQuestion({
    attemptId: attempt.id,
    questionId: question.id,
    answer: { type: 'open', answer: 'mitochondrion' }
  });
  expect(learning.attempt({ attemptId: attempt.id }).questions[0]?.answer).toStrictEqual({
    type: 'open',
    answer: 'mitochondrion'
  });
  const [event] = submitted();

  assert(event, 'missing submission');

  expect(learning.gradingSnapshot(event)).toMatchObject({
    referenceAnswer: 'mitochondrion',
    learnerAnswer: 'mitochondrion'
  });
  expect(learning.finishQuiz({ attemptId: attempt.id }).scoring.complete).toBe(false);
  const publishGrade = (score: number, feedback: string) =>
    learning.publishGrade({
      attemptId: attempt.id,
      questionId: question.id,
      expectedAnswerHash: event.answerHash,
      score,
      feedback
    });

  publishGrade(1, 'Correct.');
  expect(learning.attempt({ attemptId: attempt.id })).toMatchObject({
    status: 'completed',
    scoring: { score: 1 },
    questions: [{ kind: 'fill_blank', referenceAnswer: 'mitochondrion', feedback: 'Correct.' }]
  });
  publishGrade(0, 'Changed.');
  expect(learning.attempt({ attemptId: attempt.id })).toMatchObject({
    status: 'completed',
    scoring: { score: 1 }
  });
  expect(
    write((orm) =>
      orm
        .update(s.material_quiz_responses)
        .set({ score: 0 })
        .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
        .run()
    )
  ).toThrow();
  const openQuiz = learning.startQuiz({
    versionId: material.version.id,
    configuration: { ...configuration, questionKind: 'open' }
  });

  expect(openQuiz.questions.map((item) => item.kind)).toStrictEqual(['open']);
  expect(foreignKeys()).toStrictEqual([]);
  expect(
    database.read((tx) =>
      tx.orm
        .select()
        .from(s.material_quiz_responses)
        .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
        .get()
    )?.question_kind
  ).toBe('fill_blank');
});
