import { defaultQuizSettings } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Tests matching persistence and grading using the real SQLite service boundary.     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Checks answer secrecy, partial scores and malicious matching submissions.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Private learning stores own matching behavior inside caller transactions.                │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { eq, sql } from '@study/db';
import * as s from '@study/db';
import { test } from '@study/testing';
import { Layer } from 'effect';

import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';

import { Learning } from './index.ts';

test.server.stable(
  'matching saves associations, hides mappings, grades each pair and rejects foreign permutations',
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
      title: 'Cell matching',
      publish: true,
      content: {
        kind: 'quiz',
        questions: [
          {
            kind: 'matching',
            prompt: 'Match each component.',
            explanation: 'Distinct cell functions.',
            pairs: [
              { term: 'Nucleus', definition: 'Stores DNA' },
              { term: 'Ribosome', definition: 'Builds proteins' },
              { term: 'Mitochondrion', definition: 'Produces ATP' }
            ]
          }
        ]
      }
    });

    assert.ok(material.version.content.kind === 'quiz');
    const canonical = material.version.content.questions[0]!;

    assert.ok(canonical.kind === 'matching');
    const csv = await materials.exportMaterialVersion({
      id: material.version.id,
      format: 'csv'
    });

    assert.ok(new TextDecoder().decode(csv.bytes).includes('Stores DNA'));
    const configuration = {
      ...defaultQuizSettings,
      questionKind: 'matching' as const,
      shuffleChoices: false
    };
    const attempt = await learning.startQuiz({
      versionId: material.version.id,
      configuration
    });
    const question = attempt.questions[0]!;

    assert.ok(question.kind === 'matching');
    assert.ok(!('pairs' in question));
    assert.ok(!('explanation' in question));
    assert.deepEqual(
      question.terms.map((t) => Object.keys(t).sort()),
      Array(3).fill(['id', 'text'])
    );
    assert.deepEqual(
      question.definitions.map((t) => Object.keys(t).sort()),
      Array(3).fill(['id', 'text'])
    );
    const definitionIds = new Set(question.definitions.map((d) => String(d.id)));

    assert.ok(question.terms.every((t) => !definitionIds.has(t.id)));

    const restored = await learning.attempt(attempt.id);

    assert.deepEqual(restored, attempt);
    const associations = canonical.pairs.map((p) => ({
      termId: p.termId,
      definitionId: p.definitionId
    }));
    const otherMaterial = await materials.create({
      title: 'Other',
      publish: true,
      content: {
        kind: 'quiz',
        questions: [
          {
            kind: 'matching',
            prompt: 'Other',
            explanation: 'Other',
            pairs: [
              { term: 'A', definition: 'a' },
              { term: 'B', definition: 'b' }
            ]
          }
        ]
      }
    });

    assert.ok(otherMaterial.version.content.kind === 'quiz');
    const other = otherMaterial.version.content.questions[0]!;

    assert.ok(other.kind === 'matching');

    for (const invalid of [
      associations.slice(1),
      [associations[0]!, associations[0]!, associations[2]!],
      associations.map((a) => ({ ...a, definitionId: associations[0]!.definitionId })),
      [{ ...associations[0]!, termId: other.pairs[0]!.termId }, ...associations.slice(1)],
      [
        { ...associations[0]!, definitionId: other.pairs[0]!.definitionId },
        ...associations.slice(1)
      ]
    ]) {
      await expect(
        learning.answerQuestion({
          attemptId: attempt.id,
          questionId: question.id,
          answer: { type: 'matching', associations: invalid }
        })
      ).rejects.toMatchObject({ kind: 'invalid_input' });
    }

    const pending = await learning.startQuiz({
      versionId: material.version.id,
      configuration
    });
    const valid = await learning.answerQuestion({
      attemptId: pending.id,
      questionId: question.id,
      answer: { type: 'matching', associations }
    });

    assert.ok(valid.status === 'in_progress');

    for (const malicious of [
      associations.slice(1),
      [associations[0], associations[0], associations[2]],
      [{ ...associations[0], definitionId: other.pairs[0]!.definitionId }, ...associations.slice(1)]
    ])
      assert.throws(() =>
        db
          .update(s.material_quiz_responses)
          .set({ answer: JSON.stringify(malicious) })
          .where(eq(s.material_quiz_responses.attempt_id, pending.id))
          .run()
      );

    assert.throws(() =>
      db
        .update(s.material_quiz_attempt_questions)
        .set({ matching_order: [associations[0]!.definitionId] })
        .where(eq(s.material_quiz_attempt_questions.attempt_id, pending.id))
        .run()
    );
    const partial = associations.map((a, i) => ({
      ...a,
      definitionId: associations[i === 0 ? 1 : i === 1 ? 0 : i]!.definitionId
    }));

    await learning.answerQuestion({
      attemptId: attempt.id,
      questionId: question.id,
      answer: { type: 'matching', associations: partial }
    });
    assert.deepEqual((await learning.attempt(attempt.id)).questions[0]?.answer, {
      type: 'matching',
      associations: partial
    });
    const completed = await learning.finishQuiz({ attemptId: attempt.id });

    assert.equal(completed.scoring.score, 1 / 3);
    const result = completed.questions[0]!;

    assert.ok(result.kind === 'matching');
    assert.deepEqual(
      result.pairs.map((p) => p.score),
      [0, 0, 1]
    );
    assert.equal(result.explanation, canonical.explanation);
    assert.throws(() =>
      db
        .update(s.material_quiz_responses)
        .set({ answer: '[]' })
        .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
        .run()
    );

    for (const [offset, score] of [
      [0, 1],
      [1, 0]
    ] as const) {
      const next = await learning.startQuiz({
        versionId: material.version.id,
        configuration
      });

      await learning.answerQuestion({
        attemptId: next.id,
        questionId: question.id,
        answer: {
          type: 'matching',
          associations: associations.map((a, i) => ({
            ...a,
            definitionId: associations[(i + offset) % associations.length]!.definitionId
          }))
        }
      });
      assert.equal((await learning.finishQuiz({ attemptId: next.id })).scoring.score, score);
    }

    assert.equal(
      db
        .select()
        .from(s.workflowEvents)
        .all()
        .filter((e) => e.type === 'QuizAnswerSubmitted').length,
      0
    );
    assert.deepEqual(db.all(sql`PRAGMA foreign_key_check`), []);
    await host.reopen();
    const reopened = host.context.db.orm;

    expect(reopened.select().from(s.material_quiz_questions).all()[0]?.matching_pairs).toHaveLength(
      3
    );
    assert.ok(
      reopened
        .select()
        .from(s.material_quiz_attempt_questions)
        .all()
        .every((q) => q.matching_order?.length === 3)
    );
    expect(reopened.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);
