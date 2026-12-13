import { defaultQuizSettings } from '@study/server/api';
import { assert, expect, test } from 'vite-plus/test';

import type { DatabaseService } from '#core/database/database.service';
import * as s from '#core/database/index';
import { eq } from '#core/database/index';

import { openLearningApp, questions } from '../../../test/testing/learning-service.ts';
import type { QuizAnswerSubmitted } from '../../api/events.ts';
import type { ProjectId, QuizAttemptId, QuizChoiceId } from '../../api/ids.ts';
import type { MaterialsService } from '../../materials/materials.service.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

/** How many questions and choices an attempt has selected. */
async function selectedRows(
  database: DatabaseService,
  attemptId: QuizAttemptId
): Promise<number[]> {
  return database.read(
    async (tx) =>
      await Array.fromAsync(
        [s.material_quiz_attempt_questions, s.material_quiz_attempt_choices],
        async (table) =>
          (await tx.orm.select().from(table).where(eq(table.attempt_id, attemptId)).all()).length
      )
  );
}

async function createMixedQuiz(materials: MaterialsService, projectId: ProjectId) {
  return materials.create({
    title: 'Q',
    projectId,
    publish: true,
    content: {
      kind: 'quiz',
      questions: [
        {
          kind: 'open',
          prompt: 'Question',
          explanation: 'Explanation',
          referenceAnswer: 'Question reference'
        },
        {
          kind: 'single_choice',
          prompt: 'Choice',
          explanation: 'Explanation',
          choices: [
            { text: 'Correct', isCorrect: true },
            { text: 'Incorrect', isCorrect: false }
          ]
        }
      ]
    }
  });
}

test('missing attempts and collections are typed failures', async () => {
  const { learning } = await openLearningApp();
  const projectId = 999n as ProjectId;
  const notFound = expect.objectContaining({ kind: 'not_found' });

  for (const missing of [
    async () => learning.attempt({ attemptId: 999n as QuizAttemptId }),
    async () => learning.dueCards({ projectId, limit: 10 }),
    async () => learning.attempts({ projectId, limit: 10 }),
    async () => learning.studySummary({ projectId })
  ])
    await expect(missing()).rejects.toThrow(notFound);
});

test('quiz submissions preserve snapshots, validate ownership and emit a durable event', async () => {
  const { learning, materials, projects, database, outbox, submitted, exec } =
    await openLearningApp();
  const project = await projects.create({ name: 'P' });
  const material = await createMixedQuiz(materials, project.id);
  const version = material.version;
  const [q, choiceQuestion] = questions(version);

  assert(q?.kind === 'open' && choiceQuestion?.kind === 'single_choice', 'unexpected questions');

  const choice = choiceQuestion.choices[0]!;
  const openQuiz = (prompt: string) => ({
    kind: 'quiz' as const,
    questions: [
      {
        kind: 'open' as const,
        prompt,
        explanation: 'E',
        referenceAnswer: `${prompt} reference`
      }
    ]
  });
  const other = await materials.create({
    title: 'Other',
    publish: true,
    content: openQuiz('Other')
  });
  const otherQuestion = questions(other.version)[0]!;
  const next = await materials.createVersion({
    materialId: material.id,
    content: openQuiz('Next'),
    publish: true
  });
  const nextQuestion = questions(next)[0]!;
  const a = await learning.startQuiz({ versionId: version.id });
  const input = {
    attemptId: a.id,
    questionId: q.id,
    answer: { type: 'open' as const, answer: 'answer' }
  };

  await learning.answerQuestion(input);
  await learning.answerQuestion({
    attemptId: a.id,
    questionId: choiceQuestion.id,
    answer: { type: 'choice', choiceIds: [choice.id] }
  });
  const [event] = await submitted();

  expect(event?.attemptId).toBe(a.id);

  assert(event, 'missing event');

  const otherAttempt = await learning.startQuiz({ versionId: other.version.id });

  for (const rejected of [
    async () =>
      learning.answerQuestion({
        ...input,
        answer: { type: 'choice', choiceIds: [1n as QuizChoiceId] }
      }),
    async () => learning.answerQuestion({ ...input, questionId: otherQuestion.id }),
    async () => learning.answerQuestion({ ...input, questionId: nextQuestion.id }),
    async () => learning.gradingSnapshot({ ...event, attemptId: otherAttempt.id }),
    async () => learning.gradingSnapshot({ ...event, questionId: otherQuestion.id }),
    async () => learning.gradingSnapshot({ ...event, questionId: nextQuestion.id }),
    async () => learning.gradingSnapshot({ ...event, answerHash: 'forged' })
  ])
    await expect(rejected()).rejects.toThrow(invalid);

  expect(await learning.gradingSnapshot(event)).toMatchObject({
    prompt: 'Question',
    referenceAnswer: 'Question reference',
    learnerAnswer: 'answer',
    versionId: version.id
  });

  const grade = {
    attemptId: a.id,
    questionId: q.id,
    expectedAnswerHash: event.answerHash,
    score: 0.5,
    feedback: 'Good'
  };
  const response = async () =>
    database.read(async (tx) =>
      tx.orm
        .select()
        .from(s.material_quiz_responses)
        .where(eq(s.material_quiz_responses.question_id, q.id))
        .get()
    );

  await learning.publishGrade(grade);
  await learning.publishGrade({ ...grade, score: 1 });
  expect((await response())?.score).toBe(0.5);
  await learning.answerQuestion({ ...input, answer: { type: 'open', answer: 'new answer' } });
  await expect(learning.publishGrade(grade)).rejects.toThrow(invalid);
  await exec(
    `CREATE TRIGGER reject_quiz_event BEFORE INSERT ON workflow_events BEGIN SELECT RAISE(ABORT, 'rejected'); END`
  );
  await expect(
    learning.answerQuestion({ ...input, answer: { type: 'open', answer: 'rolled back' } })
  ).rejects.toThrow();
  expect((await response())?.answer).toBe('new answer');
  await exec('DROP TRIGGER reject_quiz_event');
  const resubmitted = (await submitted()).findLast((submitted) => submitted.questionId === q.id);

  await learning.publishGrade({ ...grade, expectedAnswerHash: resubmitted!.answerHash });
  const done = await learning.finishQuiz({ attemptId: a.id });

  expect(done.questions.map((question) => question.score)).toStrictEqual([0.5, 1]);
  expect(await learning.studySummary({ projectId: project.id })).toMatchObject({
    retry: { materialId: material.id, title: 'Q' },
    lastStudiedAt: done.finishedAt
  });
  await expect(learning.answerQuestion(input)).rejects.toThrow(invalid);
  expect(await submitted()).toHaveLength(2);

  for (const [index, questionId] of [q.id, nextQuestion.id].entries()) {
    const foreign: QuizAnswerSubmitted = {
      ...event,
      eventId: `foreign-${index}`,
      attemptId: otherAttempt.id,
      questionId
    };

    await database.transaction(['learning'], async (tx) => outbox.emit(tx, foreign));
    await expect(learning.gradingSnapshot(foreign)).rejects.toThrow(invalid);
  }
});

test('rolls back failed attempt selection and keeps selected questions through grading', async () => {
  const { learning, materials, projects, database, exec } = await openLearningApp();
  const project = await projects.create({ name: 'P' });
  const material = await createMixedQuiz(materials, project.id);
  const version = material.version;
  const [q, choiceQuestion] = questions(version);

  assert(q?.kind === 'open' && choiceQuestion?.kind === 'single_choice');

  const [correct, incorrect] = choiceQuestion.choices;
  const choiceConfig = {
    ...defaultQuizSettings,
    questionCount: 1,
    questionKind: 'choice'
  } as const;
  const earlier = await learning.startQuiz({ versionId: version.id, configuration: choiceConfig });

  await learning.answerQuestion({
    attemptId: earlier.id,
    questionId: choiceQuestion.id,
    answer: { type: 'choice', choiceIds: [incorrect!.id] }
  });
  await learning.finishQuiz({ attemptId: earlier.id });
  expect((await learning.studySummary({ projectId: project.id })).retry).toMatchObject({
    materialId: material.id
  });
  const counts = async () =>
    database.read(async (tx) => [
      (await tx.orm.select().from(s.material_quiz_attempts).all()).length,
      (await tx.orm.select().from(s.material_quiz_attempt_questions).all()).length
    ]);
  const countsBeforeFailure = await counts();

  await exec(
    `CREATE TRIGGER reject_attempt_choice BEFORE INSERT ON material_quiz_attempt_choices BEGIN SELECT RAISE(ABORT, 'rejected'); END`
  );
  await expect(learning.startQuiz({ versionId: version.id })).rejects.toThrow();
  await exec('DROP TRIGGER reject_attempt_choice');
  expect(await counts()).toStrictEqual(countsBeforeFailure);
  const selected = await learning.startQuiz({
    versionId: version.id,
    configuration: {
      ...choiceConfig,
      questionOrder: 'shuffle',
      shuffleChoices: true
    }
  });

  expect(selected.questions.map((question) => question.id)).toStrictEqual([choiceQuestion.id]);
  expect((await learning.attempt({ attemptId: selected.id })).questions).toStrictEqual(
    selected.questions
  );
  await expect(
    learning.answerQuestion({
      attemptId: selected.id,
      questionId: q.id,
      answer: { type: 'open', answer: 'excluded' }
    })
  ).rejects.toThrow(invalid);
  await learning.answerQuestion({
    attemptId: selected.id,
    questionId: choiceQuestion.id,
    answer: { type: 'choice', choiceIds: [correct!.id] }
  });
  const selectedResult = await learning.finishQuiz({ attemptId: selected.id });

  expect(selectedResult).toMatchObject({
    status: 'completed',
    scoring: { questionCount: 1, score: 1 }
  });
  expect((await learning.studySummary({ projectId: project.id })).retry).toBeNull();
  expect(await learning.attempt({ attemptId: selected.id })).toStrictEqual(selectedResult);
  const disposable = await learning.startQuiz({ versionId: version.id });
  const selections = async () => selectedRows(database, disposable.id);

  expect((await selections())[1]).toBeGreaterThan(0);
  await database.transaction(['learning'], async (tx) =>
    tx.orm
      .delete(s.material_quiz_attempts)
      .where(eq(s.material_quiz_attempts.id, disposable.id))
      .run()
  );
  expect(await selections()).toStrictEqual([0, 0]);
  const sourceSelection = await learning.startQuiz({
    versionId: version.id,
    configuration: {
      ...defaultQuizSettings,
      questionCount: 1,
      questionOrder: 'source',
      shuffleChoices: false,
      questionKind: 'all'
    }
  });

  expect(sourceSelection.questions.map((question) => question.id)).toStrictEqual([q.id]);
});
