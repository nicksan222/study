import { quizOrderingItemIdSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies ordering practice persistence and deterministic grading behavior.         │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Tests answer secrecy, filtering and saved learner permutations.                        │
 * │ - Exercises immutable answers and real SQLite ownership guards.                          │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses feature services and real database records without model execution.                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { orderingAnswerJsonSchema } from '@study/contracts';
import { materialAidExportSchema } from '@study/contracts';
import { defaultQuizSettings } from '@study/contracts';
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { test } from '@study/testing';
import { Layer, Schema } from 'effect';

import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';

import { Learning } from './index.ts';

test.server.stable(
  'ordering attempts hide canonical order, restore permutations and grade exactly',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(
      Learning.layer.pipe(
        Layer.provideMerge(Settings.layer),
        Layer.provideMerge(Materials.layer),
        Layer.provideMerge(Pages.layer)
      )
    );
    const db = host.context.db.orm;
    const materials = await host.use(Materials);
    const learning = await host.use(Learning);
    const material = await materials.create({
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
    const version = await materials.materialVersion({ id: material.version.id });

    assert.ok(version.content.kind === 'quiz');
    const canonical = version.content.questions[0]!;

    assert.ok(canonical.kind === 'ordering');

    for (const format of ['aid_json', 'csv'] as const) {
      const file = await materials.exportMaterialVersion({
        id: material.version.id,
        format
      });
      const text = new TextDecoder().decode(file.bytes);

      assert.ok(text.includes('ordering'));
      assert.ok(text.includes('A'));

      if (format === 'aid_json') {
        const exported = Schema.decodeUnknownSync(
          Schema.fromJsonString(Schema.toCodecJson(materialAidExportSchema))
        )(text);

        assert.deepEqual(exported.version.content, version.content);
      }
    }

    const correct = canonical.items.map((item) => item.id);
    const other = version.content.questions[1]!;

    assert.ok(other.kind === 'ordering');

    const completedAttempts = [];

    for (const permutation of [
      correct,
      [correct[1]!, correct[0]!, correct[2]!],
      [...correct].reverse()
    ]) {
      const attempt = await learning.startQuiz({
        versionId: material.version.id,
        configuration: {
          ...defaultQuizSettings,
          questionKind: 'ordering',
          questionCount: 1,
          shuffleChoices: false
        }
      });
      const question = attempt.questions[0]!;

      assert.ok(question.kind === 'ordering');
      assert.ok(!('explanation' in question));
      assert.ok(!('correctItemIds' in question));
      assert.deepEqual(Object.keys(question.items[0]!).sort(), ['id', 'text']);
      assert.deepEqual((await learning.attempt(attempt.id)).questions, attempt.questions);

      for (const itemIds of [
        correct.slice(1),
        [correct[0]!, correct[1]!, other.items[0]!.id],
        [correct[0]!, correct[0]!, correct[2]!],
        [
          correct[0]!,
          correct[1]!,
          Schema.decodeUnknownSync(quizOrderingItemIdSchema)(9223372036854775807n)
        ]
      ]) {
        await expect(
          learning.answerQuestion({
            attemptId: attempt.id,
            questionId: question.id,
            answer: { type: 'ordering', itemIds }
          })
        ).rejects.toMatchObject({ kind: 'invalid_input' });
      }

      await expect(
        learning.answerQuestion({
          attemptId: attempt.id,
          questionId: question.id,
          answer: { type: 'open', answer: 'A B C' }
        })
      ).rejects.toMatchObject({ kind: 'invalid_input' });
      await learning.answerQuestion({
        attemptId: attempt.id,
        questionId: question.id,
        answer: { type: 'ordering', itemIds: permutation }
      });
      assert.deepEqual((await learning.attempt(attempt.id)).questions[0]!.answer, {
        type: 'ordering',
        itemIds: permutation
      });
      assert.throws(() =>
        db
          .update(s.material_quiz_responses)
          .set({ answer: '{"type":"ordering","itemIds":["1","1"]}' })
          .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
          .run()
      );
      const completed = await learning.finishQuiz({ attemptId: attempt.id });

      assert.equal(completed.scoring.complete, true);
      assert.equal(completed.scoring.score, permutation === correct ? 1 : 0);
      const result = completed.questions[0]!;

      assert.ok(result.kind === 'ordering');
      assert.deepEqual(result.correctItemIds, correct);
      assert.equal(result.explanation, canonical.explanation);
      assert.throws(() =>
        db
          .update(s.material_quiz_responses)
          .set({ score: 0.5 })
          .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
          .run()
      );
      assert.throws(() =>
        db
          .update(s.material_quiz_ordering_items)
          .set({ text: 'Changed' })
          .where(eq(s.material_quiz_ordering_items.question_id, question.id))
          .run()
      );
      assert.deepEqual(db.all(sql`PRAGMA foreign_key_check`), []);
      completedAttempts.push(completed);
    }

    await host.reopen();
    const reopened = host.context.db.orm;

    for (const attempt of completedAttempts) {
      const response = reopened
        .select()
        .from(s.material_quiz_responses)
        .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
        .get();

      assert.ok(response);
      expect(Schema.decodeUnknownSync(orderingAnswerJsonSchema)(response.answer)).toStrictEqual(
        attempt.questions[0]!.answer
      );
    }

    expect(reopened.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);
