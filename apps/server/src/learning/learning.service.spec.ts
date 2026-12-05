import { createBlock, defaultQuizSettings } from '@study/contracts';
import type {
  MaterialVersionDetailDto,
  ProjectId,
  QuizAnswerSubmitted,
  QuizAttemptId,
  QuizChoiceId
} from '@study/contracts';
import * as s from '@study/db';
import { eq, sql } from '@study/db';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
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

  const database = app.get(DatabaseService);
  const outbox = app.get(OutboxService);

  return {
    app,
    database,
    outbox,
    learning: app.get(LearningService),
    materials: app.get(MaterialsService),
    projects: app.get(ProjectsService),
    /** Committed workflow events of one type, oldest first. */
    events<T extends string>(type: T) {
      return database
        .read((tx) => tx.orm.select().from(s.workflowEvents).orderBy(sql`rowid`).all())
        .filter((row) => row.type === type)
        .map((row) => outbox.decode(row.payload));
    },
    exec(statement: string) {
      database.transaction(['learning'], (tx) => tx.exec(statement));
    }
  };
}

function questions(version: MaterialVersionDetailDto) {
  if (version.kind !== 'quiz') throw new Error('expected a quiz');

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

    if (q?.kind !== 'open' || choiceQuestion?.kind !== 'single_choice')
      throw new Error('unexpected questions');

    const choice = choiceQuestion.choices[0]!;
    const openQuiz = (prompt: string) =>
      ({
        kind: 'quiz',
        questions: [{ kind: 'open', prompt, explanation: 'E', referenceAnswer: `${prompt} reference` }]
      }) as const;
    const other = materials.create({ title: 'Other', publish: true, content: openQuiz('Other') });
    const otherQuestion = questions(other.version)[0]!;
    const next = materials.createVersion({
      materialId: material.id,
      content: openQuiz('Next'),
      publish: true
    });
    const nextQuestion = questions(next)[0]!;
    const a = learning.startQuiz({ versionId: version.id });
    const input = { attemptId: a.id, questionId: q.id, answer: { type: 'open' as const, answer: 'answer' } };

    learning.answerQuestion(input);
    learning.answerQuestion({
      attemptId: a.id,
      questionId: choiceQuestion.id,
      answer: { type: 'choice', choiceIds: [choice.id] }
    });
    const [event] = events('QuizAnswerSubmitted') as QuizAnswerSubmitted[];

    expect(event?.attemptId).toBe(a.id);

    if (!event) throw new Error('missing event');

    const otherAttempt = learning.startQuiz({ versionId: other.version.id });

    for (const rejected of [
      () => learning.answerQuestion({ ...input, answer: { type: 'choice', choiceIds: [1n as QuizChoiceId] } }),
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
    expect(learning.attempt({ attemptId: selected.id }).questions).toStrictEqual(selected.questions);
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
    const selections = () =>
      database.read((tx) =>
        [s.material_quiz_attempt_questions, s.material_quiz_attempt_choices].map(
          (table) =>
            tx.orm.select().from(table).where(eq(table.attempt_id, disposable.id)).all().length
        )
      );

    expect(selections()[1]).toBeGreaterThan(0);
    database.transaction(['learning'], (tx) =>
      tx.orm.delete(s.material_quiz_attempts).where(eq(s.material_quiz_attempts.id, disposable.id)).run()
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

    expect(learning.reviewCard({ versionId: version.id, cardId, rating: 'good' }).schedule.reps).toBe(1n);
    expect(learning.reviewHistory({ versionId: version.id, cardId, limit: 10 }).items).toHaveLength(1);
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
    expect(first.slots.map((slot) => slot.slotId)).toStrictEqual(second.slots.map((slot) => slot.slotId));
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
