import { quizChoiceIdSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies true or false persistence and deterministic grading behavior.             │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Tests answer secrecy, exact filters and deterministic scoring.                         │
 * │ - Exercises canonical exports, saved history and SQLite persistence.                     │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses feature services and real database records without model execution.                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { defaultQuizSettings } from '@study/contracts';
import { test } from '@study/testing';
import { Layer, Schema } from 'effect';

import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';

import { Learning } from './index.ts';

const explanation = 'ATP is an energy carrier.';

for (const truth of [true, false])
  for (const feedbackTiming of ['end', 'immediate'] as const)
    test.server.stable(
      `${truth ? 'True' : 'False'} statement attempts with ${feedbackTiming} feedback validate, resume and review both verdicts`,
      async ({ feature, assert: assertions, expect }) => {
        const assert: test.Assert = assertions;
        const host = await feature(
          Learning.layer.pipe(
            Layer.provideMerge(Settings.layer),
            Layer.provideMerge(Materials.layer),
            Layer.provideMerge(Pages.layer)
          )
        );
        const materials = await host.use(Materials);
        const learning = await host.use(Learning);
        const material = await materials.create({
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

        for (const format of ['aid_json', 'csv'] as const) {
          const exported = await materials.exportMaterialVersion({
            id: material.version.id,
            format
          });

          expect(new TextDecoder().decode(exported.bytes)).toContain('true_false');
        }

        for (const correct of [true, false]) {
          const attempt = await learning.startQuiz({
            versionId: material.version.id,
            configuration: { ...defaultQuizSettings, questionKind: 'true_false', feedbackTiming }
          });

          expect(attempt.questions).toHaveLength(1);
          const question = attempt.questions[0]!;

          assert.ok(question.kind === 'true_false');
          expect(question).not.toHaveProperty('explanation');
          expect(question).not.toHaveProperty('score');
          assert.ok(question.choices.every((c) => !('isCorrect' in c)));
          expect(attempt.results).toStrictEqual([]);

          for (const answer of [
            { type: 'open' as const, answer: 'true' },
            {
              type: 'choice' as const,
              choiceIds: [question.choices[0]!.id, question.choices[0]!.id]
            },
            { type: 'choice' as const, choiceIds: question.choices.map((c) => c.id) },
            {
              type: 'choice' as const,
              choiceIds: [Schema.decodeUnknownSync(quizChoiceIdSchema)(999999n)]
            }
          ]) {
            await expect(
              learning.answerQuestion({ attemptId: attempt.id, questionId: question.id, answer })
            ).rejects.toMatchObject({ kind: 'invalid_input' });
          }

          const choiceIds = [
            question.choices.find((c) => c.text === (correct === truth ? 'true' : 'false'))!.id
          ];
          const saved = await learning.answerQuestion({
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
          const resumed = await learning.attempt(attempt.id);

          expect(resumed).toStrictEqual(saved);
          expect(resumed.questions[0]?.answer).toStrictEqual({ type: 'choice', choiceIds });
          const finished = await learning.finishQuiz({ attemptId: attempt.id });

          expect(finished.scoring.score).toBe(Number(correct));
          const result = finished.questions[0]!;

          assert.ok(result.kind === 'true_false');
          expect(result.choices.find((c) => c.isCorrect)?.text).toBe(truth ? 'true' : 'false');
          expect(result.explanation).toBe(explanation);
          expect(await learning.attempt(attempt.id)).toStrictEqual(finished);
          const history = await learning.attempts({ materialId: material.id, limit: 50 });

          assert.ok(
            history.items.some(
              (item) => item.attempt.id === attempt.id && item.attempt.status === 'completed'
            )
          );
          expect(await learning.materialProgress({ materialIds: [material.id] })).toStrictEqual([
            {
              materialId: material.id,
              items: 2,
              lastAttempt: { correct: Number(correct), total: 1 },
              dueCards: 0
            }
          ]);
        }
      }
    );
