import { createBlock, defaultQuizSettings, orderingAnswerJsonSchema } from '@study/contracts';
import type {
  MaterialVersionDetailDto,
  ProjectId,
  QuizAnswerSubmitted,
  QuizAttemptCompleted,
  QuizAttemptId,
  QuizChoiceId,
  QuizOrderingItemId
} from '@study/contracts';
import { afterEach, assert, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import * as s from '../core/database/index.ts';
import { eq, sql } from '../core/database/index.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { MaterialsService } from '../materials/materials.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { LearningService } from './learning.service.ts';

const apps: TestApp[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const decoder = new TextDecoder();

/** JSON text as the database stores it, with identifiers written as strings. */
function storedJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? String(item) : item
  );
}

/** How many questions and choices an attempt has selected. */
function selectedRows(database: DatabaseService, attemptId: QuizAttemptId): number[] {
  return database.read((tx) =>
    [s.material_quiz_attempt_questions, s.material_quiz_attempt_choices].map(
      (table) => tx.orm.select().from(table).where(eq(table.attempt_id, attemptId)).all().length
    )
  );
}

const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

async function open() {
  const app = await createTestApp({ clock: new TestClock(1_000_000_000) });

  apps.push(app);

  return services(app);
}

function services(app: TestApp) {
  const database = app.get(DatabaseService);
  const outbox = app.get(OutboxService);
  /** Committed workflow events of one type, oldest first. */
  const events = (type: string) =>
    database
      .read((tx) =>
        tx.orm
          .select()
          .from(s.workflowEvents)
          .orderBy(sql`rowid`)
          .all()
      )
      .filter((row) => row.type === type)
      .map((row) => outbox.decode(row.payload));

  return {
    app,
    database,
    outbox,
    learning: app.get(LearningService),
    materials: app.get(MaterialsService),
    projects: app.get(ProjectsService),
    events,
    /** Submitted answers, oldest first. */
    submitted() {
      return events('QuizAnswerSubmitted') as QuizAnswerSubmitted[];
    },
    exec(statement: string) {
      database.transaction(['learning'], (tx) => tx.orm.run(sql.raw(statement)));
    },
    /** Runs a write directly against the learning tables, as a damaged or hostile client would. */
    write(work: (orm: Transaction['orm']) => unknown) {
      return () => database.transaction(['learning'], (tx) => work(tx.orm));
    },
    foreignKeys() {
      return database.read((tx) => tx.orm.all(sql`PRAGMA foreign_key_check`));
    }
  };
}

function questions(version: MaterialVersionDetailDto) {
  assert(version.kind === 'quiz', 'expected a quiz');

  return version.content.questions;
}

describe('LearningService', () => {
  test('missing attempts and collections are typed failures', async () => {
    const { learning } = await open();
    const projectId = 999n as ProjectId;
    const notFound = expect.objectContaining({ kind: 'not_found' });

    for (const missing of [
      () => learning.attempt({ attemptId: 999n as QuizAttemptId }),
      () => learning.dueCards({ projectId, limit: 10 }),
      () => learning.attempts({ projectId, limit: 10 }),
      () => learning.studySummary({ projectId })
    ])
      expect(missing).toThrow(notFound);
  });

  test('quiz submissions preserve snapshots, validate ownership and emit a durable event', async () => {
    const { learning, materials, projects, database, outbox, events, exec } = await open();
    const project = projects.create({ name: 'P' });
    const material = materials.create({
      title: 'Q',
      projectId: project.id,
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
    const other = materials.create({ title: 'Other', publish: true, content: openQuiz('Other') });
    const otherQuestion = questions(other.version)[0]!;
    const next = materials.createVersion({
      materialId: material.id,
      content: openQuiz('Next'),
      publish: true
    });
    const nextQuestion = questions(next)[0]!;
    const a = learning.startQuiz({ versionId: version.id });
    const input = {
      attemptId: a.id,
      questionId: q.id,
      answer: { type: 'open' as const, answer: 'answer' }
    };

    learning.answerQuestion(input);
    learning.answerQuestion({
      attemptId: a.id,
      questionId: choiceQuestion.id,
      answer: { type: 'choice', choiceIds: [choice.id] }
    });
    const [event] = events('QuizAnswerSubmitted') as QuizAnswerSubmitted[];

    expect(event?.attemptId).toBe(a.id);

    assert(event, 'missing event');

    const otherAttempt = learning.startQuiz({ versionId: other.version.id });

    for (const rejected of [
      () =>
        learning.answerQuestion({
          ...input,
          answer: { type: 'choice', choiceIds: [1n as QuizChoiceId] }
        }),
      () => learning.answerQuestion({ ...input, questionId: otherQuestion.id }),
      () => learning.answerQuestion({ ...input, questionId: nextQuestion.id }),
      () => learning.gradingSnapshot({ ...event, attemptId: otherAttempt.id }),
      () => learning.gradingSnapshot({ ...event, questionId: otherQuestion.id }),
      () => learning.gradingSnapshot({ ...event, questionId: nextQuestion.id }),
      () => learning.gradingSnapshot({ ...event, answerHash: 'forged' })
    ])
      expect(rejected).toThrow(invalid);

    expect(learning.gradingSnapshot(event)).toMatchObject({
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
    const response = () =>
      database.read((tx) =>
        tx.orm
          .select()
          .from(s.material_quiz_responses)
          .where(eq(s.material_quiz_responses.question_id, q.id))
          .get()
      );

    learning.publishGrade(grade);
    learning.publishGrade({ ...grade, score: 1 });
    expect(response()?.score).toBe(0.5);
    learning.answerQuestion({ ...input, answer: { type: 'open', answer: 'new answer' } });
    expect(() => learning.publishGrade(grade)).toThrow(invalid);
    exec(
      `CREATE TRIGGER reject_quiz_event BEFORE INSERT ON workflow_events BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    expect(() =>
      learning.answerQuestion({ ...input, answer: { type: 'open', answer: 'rolled back' } })
    ).toThrow();
    expect(response()?.answer).toBe('new answer');
    exec('DROP TRIGGER reject_quiz_event');
    const resubmitted = (events('QuizAnswerSubmitted') as QuizAnswerSubmitted[]).findLast(
      (submitted) => submitted.questionId === q.id
    );

    learning.publishGrade({ ...grade, expectedAnswerHash: resubmitted!.answerHash });
    const done = learning.finishQuiz({ attemptId: a.id });

    expect(done.questions.map((question) => question.score)).toStrictEqual([0.5, 1]);
    expect(learning.studySummary({ projectId: project.id })).toMatchObject({
      retry: { materialId: material.id, title: 'Q' },
      lastStudiedAt: done.finishedAt
    });
    expect(() => learning.answerQuestion(input)).toThrow(invalid);
    expect(events('QuizAnswerSubmitted')).toHaveLength(2);

    for (const [index, questionId] of [q.id, nextQuestion.id].entries()) {
      const foreign: QuizAnswerSubmitted = {
        ...event,
        eventId: `foreign-${index}`,
        attemptId: otherAttempt.id,
        questionId
      };

      database.transaction(['learning'], (tx) => outbox.emit(tx, foreign));
      expect(() => learning.gradingSnapshot(foreign)).toThrow(invalid);
    }

    const counts = () =>
      database.read((tx) => [
        tx.orm.select().from(s.material_quiz_attempts).all().length,
        tx.orm.select().from(s.material_quiz_attempt_questions).all().length
      ]);
    const countsBeforeFailure = counts();

    exec(
      `CREATE TRIGGER reject_attempt_choice BEFORE INSERT ON material_quiz_attempt_choices BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    expect(() => learning.startQuiz({ versionId: version.id })).toThrow();
    exec('DROP TRIGGER reject_attempt_choice');
    expect(counts()).toStrictEqual(countsBeforeFailure);
    const selected = learning.startQuiz({
      versionId: version.id,
      configuration: {
        ...defaultQuizSettings,
        questionCount: 1,
        questionOrder: 'shuffle',
        shuffleChoices: true,
        questionKind: 'choice'
      }
    });

    expect(selected.questions.map((question) => question.id)).toStrictEqual([choiceQuestion.id]);
    expect(learning.attempt({ attemptId: selected.id }).questions).toStrictEqual(
      selected.questions
    );
    expect(() =>
      learning.answerQuestion({
        attemptId: selected.id,
        questionId: q.id,
        answer: { type: 'open', answer: 'excluded' }
      })
    ).toThrow(invalid);
    learning.answerQuestion({
      attemptId: selected.id,
      questionId: choiceQuestion.id,
      answer: { type: 'choice', choiceIds: [choice.id] }
    });
    const selectedResult = learning.finishQuiz({ attemptId: selected.id });

    expect(selectedResult).toMatchObject({
      status: 'completed',
      scoring: { questionCount: 1, score: 1 }
    });
    expect(learning.studySummary({ projectId: project.id }).retry).toBeNull();
    expect(learning.attempt({ attemptId: selected.id })).toStrictEqual(selectedResult);
    const disposable = learning.startQuiz({ versionId: version.id });
    const selections = () => selectedRows(database, disposable.id);

    expect(selections()[1]).toBeGreaterThan(0);
    database.transaction(['learning'], (tx) =>
      tx.orm
        .delete(s.material_quiz_attempts)
        .where(eq(s.material_quiz_attempts.id, disposable.id))
        .run()
    );
    expect(selections()).toStrictEqual([0, 0]);
    const sourceSelection = learning.startQuiz({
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

  test('daily allowance limits new cards and review schedules persist', async () => {
    const { app, learning, materials, projects } = await open();
    const settings = app.get(SettingsService);
    const project = projects.create({ name: 'P' });

    settings.saveReviewSettings({ newCardsPerDay: 1 });
    const material = materials.create({
      title: 'Deck',
      projectId: project.id,
      publish: true,
      content: {
        kind: 'flashcards',
        cards: [
          { front: 'front', back: 'back' },
          { front: 'front', back: 'back' }
        ]
      }
    });
    const version = material.version;
    const due = () => learning.dueCards({ projectId: project.id, limit: 10 }).items.length;
    const dueCards = () => learning.materialProgress({ materialIds: [material.id] })[0]?.dueCards;
    const page = learning.dueCards({ projectId: project.id, limit: 10 });

    expect(page.items).toHaveLength(1);
    expect(learning.studySummary({ projectId: project.id })).toStrictEqual({
      dueToday: 1,
      lastStudiedAt: null,
      retry: null
    });
    settings.saveReviewSettings({ newCardsPerDay: 2 });
    expect(due()).toBe(2);
    expect(dueCards()).toBe(2);
    materials.archive({ id: material.id });
    expect(dueCards()).toBe(0);
    materials.unarchive({ id: material.id });
    settings.saveReviewSettings({ newCardsPerDay: 1 });
    expect(learning.materialProgress({ materialIds: [material.id] })).toStrictEqual([
      { materialId: material.id, items: 2, lastAttempt: null, dueCards: 1 }
    ]);
    const cardId = page.items[0]!.snapshot.card_id;

    expect(
      learning.reviewCard({ versionId: version.id, cardId, rating: 'good' }).schedule.reps
    ).toBe(1n);
    expect(learning.reviewHistory({ versionId: version.id, cardId, limit: 10 }).items).toHaveLength(
      1
    );
    expect(due()).toBe(0);
    expect(dueCards()).toBe(0);
    const studied = learning.studySummary({ projectId: project.id });

    expect(studied.dueToday).toBe(0);
    expect(studied.lastStudiedAt).not.toBeNull();
  });

  test('practice starts idempotently with two captured pending slots', async () => {
    const { app, database, learning, materials, projects, events } = await open();
    const pages = app.get(PagesService);
    const project = projects.create({ name: 'Practice' });
    const doc = pages.create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      title: 'Document',
      document: {
        blocks: [
          createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: 'Study', marks: [] }] })
        ],
        meta
      }
    });

    pages.attachProject({ pageId: doc.id, projectId: project.id });
    const inputs = [{ kind: 'page' as const, versionId: doc.version!.id }];
    const first = learning.startPractice({ projectId: project.id, inputs });
    const second = learning.startPractice({ projectId: project.id, inputs });
    const slotId = first.slots[0]!.slotId;

    expect(first.epoch).toBe(second.epoch);
    database.transaction(['learning'], (tx) =>
      tx.orm
        .update(s.learning_practice_slots)
        .set({ failure_kind: 'config' })
        .where(eq(s.learning_practice_slots.id, slotId))
        .run()
    );
    expect(learning.practice({ projectId: project.id }).slots[0]).toMatchObject({
      status: 'failed',
      failureKind: 'config'
    });
    expect(learning.retryPracticeQuestion({ slotId })).toMatchObject({ status: 'pending', slotId });
    learning.retryPracticeQuestion({ slotId });
    expect(first.slots.map((slot) => slot.kind)).toStrictEqual(['choice', 'choice']);
    expect(first.slots.map((slot) => slot.slotId)).toStrictEqual(
      second.slots.map((slot) => slot.slotId)
    );
    expect(events('PracticeSlotRequested')).toHaveLength(3);
    expect(learning.stopPractice({ projectId: project.id })).toMatchObject({
      enabled: false,
      slots: []
    });
    materials.openGenerationScope({ scopeId: first.epoch!, projectId: project.id });
    expect(() =>
      materials.requestMaterialGenerationAttemptOnce({
        requestId: slotId,
        generationEventId: slotId,
        request: {
          projectId: project.id,
          title: 'Question',
          kind: 'quiz',
          inputs,
          scopeId: first.epoch!,
          questionSpec: { count: 1, kind: 'choice' }
        }
      })
    ).toThrow(invalid);
    const restarted = learning.startPractice({ projectId: project.id, inputs });

    expect(restarted.epoch).not.toBe(first.epoch);
    expect(restarted.slots).toHaveLength(2);
  });
});

describe('LearningService question kinds', () => {
  test('ordering attempts hide canonical order, restore permutations and grade exactly', async () => {
    const { app, learning, materials, write, foreignKeys } = await open();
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
      expect(learning.attempt({ attemptId: attempt.id }).questions).toStrictEqual(
        attempt.questions
      );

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

    apps.push(reopened);
    const after = services(reopened);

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

  const explanation = 'ATP is an energy carrier.';

  for (const truth of [true, false])
    for (const feedbackTiming of ['end', 'immediate'] as const)
      test(`${truth ? 'true' : 'false'} statements with ${feedbackTiming} feedback validate, resume and review both verdicts`, async () => {
        const { learning, materials } = await open();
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
            decoder.decode(
              materials.exportMaterialVersion({ id: material.version.id, format }).bytes
            )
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
            question.choices.find(
              (choice) => choice.text === (correct === truth ? 'true' : 'false')
            )!.id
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

  test('matching saves associations, hides mappings, grades each pair and rejects foreign permutations', async () => {
    const { app, learning, materials, write, foreignKeys, submitted } = await open();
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
      [
        { ...associations[0]!, definitionId: other.pairs[0]!.definitionId },
        ...associations.slice(1)
      ]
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

    apps.push(reopened);
    const after = services(reopened);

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

  test('blank recall persists, hides answers, filters kinds and settles a grade after completion', async () => {
    const { database, learning, materials, write, foreignKeys, submitted } = await open();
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
});
