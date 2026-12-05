import { defaultQuizSettings } from '@study/contracts';
import { assert, expect, test } from 'vite-plus/test';

import { learningApp, openLearningApp, questions } from '../../../test/testing/learning-service.ts';
import * as s from '../../core/database/index.ts';
import { eq } from '../../core/database/index.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const decoder = new TextDecoder();

/** JSON text as the database stores it, with identifiers written as strings. */
function storedJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? String(item) : item
  );
}

test('matching saves associations, hides mappings, grades each pair and rejects foreign permutations', async () => {
  const { app, learning, materials, write, foreignKeys, submitted } = await openLearningApp();
  const material = materials.create({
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
  const canonical = questions(material.version)[0]!;

  assert(canonical.kind === 'matching', 'expected a matching question');

  expect(
    decoder.decode(
      materials.exportMaterialVersion({ id: material.version.id, format: 'csv' }).bytes
    )
  ).toContain('Stores DNA');
  const configuration = {
    ...defaultQuizSettings,
    questionKind: 'matching' as const,
    shuffleChoices: false
  };
  const attempt = learning.startQuiz({ versionId: material.version.id, configuration });
  const question = attempt.questions[0]!;

  assert(question.kind === 'matching', 'expected a matching question');

  expect(question).not.toHaveProperty('pairs');
  expect(question).not.toHaveProperty('explanation');
  expect(question.terms.map((term) => Object.keys(term).sort())).toStrictEqual(
    Array(3).fill(['id', 'text'])
  );
  expect(question.definitions.map((definition) => Object.keys(definition).sort())).toStrictEqual(
    Array(3).fill(['id', 'text'])
  );
  const definitionIds = new Set(question.definitions.map((definition) => String(definition.id)));

  expect(question.terms.every((term) => !definitionIds.has(String(term.id)))).toBe(true);
  expect(learning.attempt({ attemptId: attempt.id })).toStrictEqual(attempt);
  const associations = canonical.pairs.map((pair) => ({
    termId: pair.termId,
    definitionId: pair.definitionId
  }));
  const other = questions(
    materials.create({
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
    }).version
  )[0]!;

  assert(other.kind === 'matching', 'expected a matching question');

  for (const rejected of [
    associations.slice(1),
    [associations[0]!, associations[0]!, associations[2]!],
    associations.map((pair) => ({ ...pair, definitionId: associations[0]!.definitionId })),
    [{ ...associations[0]!, termId: other.pairs[0]!.termId }, ...associations.slice(1)],
    [{ ...associations[0]!, definitionId: other.pairs[0]!.definitionId }, ...associations.slice(1)]
  ])
    expect(() =>
      learning.answerQuestion({
        attemptId: attempt.id,
        questionId: question.id,
        answer: { type: 'matching', associations: rejected }
      })
    ).toThrow(invalid);

  const pending = learning.startQuiz({ versionId: material.version.id, configuration });
  const valid = learning.answerQuestion({
    attemptId: pending.id,
    questionId: question.id,
    answer: { type: 'matching', associations }
  });

  expect(valid.status).toBe('in_progress');

  for (const malicious of [
    associations.slice(1),
    [associations[0], associations[0], associations[2]],
    [{ ...associations[0], definitionId: other.pairs[0]!.definitionId }, ...associations.slice(1)]
  ])
    expect(
      write((orm) =>
        orm
          .update(s.material_quiz_responses)
          .set({
            answer: storedJson(malicious)
          })
          .where(eq(s.material_quiz_responses.attempt_id, pending.id))
          .run()
      )
    ).toThrow();

  expect(
    write((orm) =>
      orm
        .update(s.material_quiz_attempt_questions)
        .set({ matching_order: [associations[0]!.definitionId] })
        .where(eq(s.material_quiz_attempt_questions.attempt_id, pending.id))
        .run()
    )
  ).toThrow();
  const partial = associations.map((pair, index) => ({
    ...pair,
    definitionId: associations[index === 0 ? 1 : index === 1 ? 0 : index]!.definitionId
  }));

  learning.answerQuestion({
    attemptId: attempt.id,
    questionId: question.id,
    answer: { type: 'matching', associations: partial }
  });
  expect(learning.attempt({ attemptId: attempt.id }).questions[0]?.answer).toStrictEqual({
    type: 'matching',
    associations: partial
  });
  const completed = learning.finishQuiz({ attemptId: attempt.id });

  expect(completed.scoring.score).toBe(1 / 3);
  const result = completed.questions[0]!;

  assert(result.kind === 'matching', 'expected a matching result');

  expect(result.pairs.map((pair) => pair.score)).toStrictEqual([0, 0, 1]);
  expect(result.explanation).toBe(canonical.explanation);
  expect(
    write((orm) =>
      orm
        .update(s.material_quiz_responses)
        .set({ answer: '[]' })
        .where(eq(s.material_quiz_responses.attempt_id, attempt.id))
        .run()
    )
  ).toThrow();

  for (const [offset, score] of [
    [0, 1],
    [1, 0]
  ] as const) {
    const next = learning.startQuiz({ versionId: material.version.id, configuration });

    learning.answerQuestion({
      attemptId: next.id,
      questionId: question.id,
      answer: {
        type: 'matching',
        associations: associations.map((pair, index) => ({
          ...pair,
          definitionId: associations[(index + offset) % associations.length]!.definitionId
        }))
      }
    });
    expect(learning.finishQuiz({ attemptId: next.id }).scoring.score).toBe(score);
  }

  expect(submitted()).toHaveLength(0);
  expect(foreignKeys()).toStrictEqual([]);
  const reopened = await app.reopen();

  const after = learningApp(reopened);

  expect(
    after.database.read((tx) => tx.orm.select().from(s.material_quiz_questions).all())[0]
      ?.matching_pairs
  ).toHaveLength(3);
  expect(
    after.database
      .read((tx) => tx.orm.select().from(s.material_quiz_attempt_questions).all())
      .every((row) => row.matching_order?.length === 3)
  ).toBe(true);
  expect(after.foreignKeys()).toStrictEqual([]);
});
