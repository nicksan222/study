import { defaultQuizSettings } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies fill-in-the-blank practice persistence and durable grading behavior.      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Tests answer secrecy, filtering and delayed grade publication.                         │
 * │ - Exercises immutable answers and real SQLite ownership guards.                          │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses feature services and real database records without model execution.                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { decodeEvent, transaction } from '@study/server';
import { test } from '@study/testing';
import { Layer } from 'effect';

import { AttemptStore } from '#server/features/learning/store/index';
import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';

import { Learning } from './index.ts';

test.server.stable(
  'blank practice persists, hides answers, filters kinds and settles a grade after completion',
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
    const detail = await materials.materialVersion({ id: material.version.id });

    assert.ok(detail.content.kind === 'quiz');
    assert.ok(detail.content.questions[0]?.kind === 'fill_blank');
    expect(detail.content.questions[0].referenceAnswer).toBe('mitochondrion');
    const configuration = { ...defaultQuizSettings, questionKind: 'fill_blank' as const };
    const attempt = await learning.startQuiz({ versionId: material.version.id, configuration });

    expect(attempt.questions).toHaveLength(1);
    const question = attempt.questions[0]!;

    expect(question.kind).toBe('fill_blank');
    expect(question).not.toHaveProperty('referenceAnswer');
    expect(question).not.toHaveProperty('explanation');
    await expect(
      learning.answerQuestion({
        attemptId: attempt.id,
        questionId: question.id,
        answer: { type: 'choice', choiceIds: [] }
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    await learning.answerQuestion({
      attemptId: attempt.id,
      questionId: question.id,
      answer: { type: 'open', answer: 'mitochondrion' }
    });
    expect((await learning.attempt(attempt.id)).questions[0]?.answer).toStrictEqual({
      type: 'open',
      answer: 'mitochondrion'
    });
    const event = decodeEvent(
      db
        .select()
        .from(s.workflowEvents)
        .all()
        .find((row) => row.type === 'QuizAnswerSubmitted')!.payload
    );

    assert.ok(event.type === 'QuizAnswerSubmitted');
    expect(await learning.gradingSnapshot(event)).toMatchObject({
      referenceAnswer: 'mitochondrion',
      learnerAnswer: 'mitochondrion'
    });
    expect((await learning.finishQuiz({ attemptId: attempt.id })).scoring.complete).toBe(false);
    // The workflow uses the private settlement operation when grading finishes after completion.
    const publishGrade = (score: number, feedback: string) =>
      host.run(
        transaction((tx) =>
          tx.store(AttemptStore).publishGrade({
            attemptId: attempt.id,
            questionId: question.id,
            expectedAnswerHash: event.answerHash,
            score,
            feedback
          })
        )
      );

    await publishGrade(1, 'Correct.');
    const completed = await learning.attempt(attempt.id);

    expect(completed).toMatchObject({
      status: 'completed',
      scoring: { score: 1 },
      questions: [{ kind: 'fill_blank', referenceAnswer: 'mitochondrion', feedback: 'Correct.' }]
    });
    await publishGrade(0, 'Changed.');
    expect(await learning.attempt(attempt.id)).toMatchObject({
      status: 'completed',
      scoring: { score: 1 }
    });
    expect(() =>
      db
        .update(s.material_quiz_responses)
        .set({ score: 0 })
        .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
        .run()
    ).toThrow();
    const open = await learning.startQuiz({
      versionId: material.version.id,
      configuration: { ...configuration, questionKind: 'open' }
    });

    expect(open.questions.map((q) => q.kind)).toStrictEqual(['open']);
    expect(db.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
    expect(
      db
        .select()
        .from(s.material_quiz_responses)
        .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
        .get()?.question_kind
    ).toBe('fill_blank');
  }
);
