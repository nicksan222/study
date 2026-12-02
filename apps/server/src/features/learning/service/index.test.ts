import type { QuizAnswerSubmitted } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Covers optional versus typed missing-attempt results, quiz ownership and durable   │
 * │ submission events, daily new-card limits and review scheduling, and idempotent practice  │
 * │ slots.                                                                                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Uses SQLite-backed quiz, practice, and review records to assert service invariants.    │
 * │ - Uses database fixtures to verify service-visible invariants and failures.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite uses real SQLite fixtures and service dependencies; domain state remains owned │
 * │ by the feature implementation.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { projectIdSchema } from '@study/contracts';
import type {
  MaterialId,
  MaterialVersionId,
  ProjectId,
  QuizAttemptId,
  QuizChoiceId
} from '@study/contracts';
import { defaultQuizSettings } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import * as s from '@study/db';
import { eq, sql } from '@study/db';
import { emitEvent, transaction } from '@study/server';
import type { ServerContext } from '@study/server';
import { test } from '@study/testing';
import { Layer, Option, Schema } from 'effect';

import { AttemptStore } from '#server/features/learning/store/attempts';
import { Materials } from '#server/features/materials/index';
import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';
import { decodedEvents } from '#testing/workflow-engine';

import { Learning } from './index.ts';

const learningLayer = Learning.layer.pipe(
  Layer.provideMerge(Settings.layer),
  Layer.provideMerge(Materials.layer),
  Layer.provideMerge(Pages.layer),
  Layer.provideMerge(Notes.layer)
);

async function openLearning(feature: test.server.Context['feature']) {
  const host = await feature(learningLayer);

  return { host, db: host.context.db.orm, learning: await host.use(Learning) };
}

type Orm = ServerContext['db']['orm'];

function insertProject(db: Orm, name: string) {
  return db.insert(s.projects).values({ name, created_at: 1n, updated_at: 1n }).returning().get();
}

function insertMaterial(
  db: Orm,
  kind: 'quiz' | 'flashcards',
  title: string,
  projectId?: ProjectId
) {
  const material = db
    .insert(s.materials)
    .values({ kind, title, created_at: 1n, updated_at: 1n })
    .returning()
    .get();

  if (projectId !== undefined) {
    db.insert(s.project_materials)
      .values({ project_id: projectId, material_id: material.id })
      .run();
  }

  return material;
}

function insertVersion(db: Orm, materialId: MaterialId, kind: 'quiz' | 'flashcards', number = 1n) {
  return db
    .insert(s.material_versions)
    .values({ material_id: materialId, kind, number, created_at: 1n })
    .returning()
    .get();
}

function publish(db: Orm, versionId: MaterialVersionId) {
  db.update(s.material_versions)
    .set({ status: 'published', published_at: 1n })
    .where(eq(s.material_versions.id, versionId))
    .run();
}

/** Inserts a published quiz version holding one open question. */
function openQuiz(db: Orm, materialId: MaterialId, number: bigint, prompt: string) {
  const version = insertVersion(db, materialId, 'quiz', number);

  db.insert(s.material_quiz_versions).values({ version_id: version.id }).run();
  const question = db
    .insert(s.material_quiz_questions)
    .values({ version_id: version.id, position: 0n, kind: 'open', prompt, explanation: prompt })
    .returning()
    .get();

  db.insert(s.material_quiz_open_answers)
    .values({ question_id: question.id, reference_answer: `${prompt} reference` })
    .run();

  return { version, question };
}

test.server.stable(
  'missing attempts are optional or typed failures',
  async ({ feature, expect }) => {
    const { learning } = await openLearning(feature);
    const id = 999n as QuizAttemptId;
    const projectId = Schema.decodeUnknownSync(projectIdSchema)(999n);

    expect(Option.isNone(await learning.findAttempt(id))).toBe(true);

    for (const missing of [
      () => learning.attempt(id),
      () => learning.dueCards({ projectId, limit: 10 }),
      () => learning.attempts({ projectId, limit: 10 }),
      () => learning.studySummary({ projectId })
    ]) {
      await expect(missing()).rejects.toMatchObject({ kind: 'not_found' });
    }
  }
);

test.server.stable(
  'quiz submissions preserve snapshots, validate ownership and emit a durable event',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { host, db, learning } = await openLearning(feature);
    const invalid = { kind: 'invalid_input' };
    const project = insertProject(db, 'P');
    const material = insertMaterial(db, 'quiz', 'Q', project.id);
    const { version, question: q } = openQuiz(db, material.id, 1n, 'Question');
    const choiceQuestion = db
      .insert(s.material_quiz_questions)
      .values({
        version_id: version.id,
        position: 1n,
        kind: 'single_choice',
        prompt: 'Choice',
        explanation: 'Explanation'
      })
      .returning()
      .get();
    const [choice] = db
      .insert(s.material_quiz_choices)
      .values(
        [true, false].map((correct, position) => ({
          question_id: choiceQuestion.id,
          question_kind: 'single_choice' as const,
          position: BigInt(position),
          text: correct ? 'Correct' : 'Incorrect',
          is_correct: correct
        }))
      )
      .returning()
      .all();

    publish(db, version.id);
    insertProject(db, 'Other');
    const other = openQuiz(db, insertMaterial(db, 'quiz', 'Other').id, 1n, 'Other');
    const next = openQuiz(db, material.id, 2n, 'Next');

    publish(db, other.version.id);
    publish(db, next.version.id);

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
      answer: { type: 'choice', choiceIds: [choice!.id] }
    });
    const [event] = decodedEvents(host.context);

    assert.ok(event?.type === 'QuizAnswerSubmitted', 'wrong event');
    expect(event.attemptId).toBe(a.id);
    const otherAttempt = await learning.startQuiz({ versionId: other.version.id });

    for (const rejected of [
      () =>
        learning.answerQuestion({
          ...input,
          answer: { type: 'choice', choiceIds: [1n as QuizChoiceId] }
        }),
      () => learning.answerQuestion({ ...input, questionId: other.question.id }),
      () => learning.answerQuestion({ ...input, questionId: next.question.id }),
      () => learning.gradingSnapshot({ ...event, attemptId: otherAttempt.id }),
      () => learning.gradingSnapshot({ ...event, questionId: other.question.id }),
      () => learning.gradingSnapshot({ ...event, questionId: next.question.id }),
      () => learning.gradingSnapshot({ ...event, eventId: 'forged' })
    ]) {
      await expect(rejected()).rejects.toMatchObject(invalid);
    }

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
    const publishGrade = (value: typeof grade) =>
      host.run(transaction((tx) => tx.store(AttemptStore).publishGrade(value)));

    await publishGrade(grade);
    await publishGrade({ ...grade, score: 1 });
    expect(db.select().from(s.material_quiz_responses).get()?.score).toBe(0.5);
    await learning.answerQuestion({ ...input, answer: { type: 'open', answer: 'new answer' } });
    await expect(publishGrade(grade)).rejects.toMatchObject(invalid);
    db.run(
      sql`CREATE TRIGGER reject_quiz_event BEFORE INSERT ON workflow_events BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(
      learning.answerQuestion({ ...input, answer: { type: 'open', answer: 'rolled back' } })
    ).rejects.toBeDefined();
    expect(db.select().from(s.material_quiz_responses).get()?.answer).toBe('new answer');
    db.run(sql`DROP TRIGGER reject_quiz_event`);
    await learning.gradeResponse({
      attemptId: a.id,
      questionId: q.id,
      score: 0.5,
      feedback: 'Good'
    });
    const done = await learning.finishQuiz({ attemptId: a.id });

    expect(done.questions.map((question) => question.score)).toStrictEqual([0.5, 1]);
    expect(await learning.studySummary({ projectId: project.id })).toMatchObject({
      retry: { materialId: material.id, title: 'Q' },
      lastStudiedAt: done.finishedAt
    });
    await expect(learning.answerQuestion(input)).rejects.toMatchObject(invalid);
    expect(db.select().from(s.workflowEvents).all()).toHaveLength(2);

    for (const [index, questionId] of [q.id, next.question.id].entries()) {
      const foreignEvent: QuizAnswerSubmitted = {
        ...event,
        eventId: `foreign-${index}`,
        attemptId: otherAttempt.id,
        questionId
      };

      host.context.transaction(['learning'], (context) =>
        emitEvent(context, foreignEvent, Date.now())
      );
      await expect(learning.gradingSnapshot(foreignEvent)).rejects.toMatchObject(invalid);
    }

    const counts = () => [
      db.select().from(s.material_quiz_attempts).all().length,
      db.select().from(s.material_quiz_attempt_questions).all().length
    ];
    const countsBeforeFailure = counts();

    db.run(
      sql`CREATE TRIGGER reject_attempt_choice BEFORE INSERT ON material_quiz_attempt_choices BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(learning.startQuiz({ versionId: version.id })).rejects.toBeDefined();
    db.run(sql`DROP TRIGGER reject_attempt_choice`);
    expect(counts()).toStrictEqual(countsBeforeFailure);
    const selected = await learning.startQuiz({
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
    expect((await learning.attempt(selected.id)).questions).toStrictEqual(selected.questions);
    await expect(
      learning.answerQuestion({
        attemptId: selected.id,
        questionId: q.id,
        answer: { type: 'open', answer: 'excluded' }
      })
    ).rejects.toMatchObject(invalid);
    await learning.answerQuestion({
      attemptId: selected.id,
      questionId: choiceQuestion.id,
      answer: { type: 'choice', choiceIds: [choice!.id] }
    });
    const selectedResult = await learning.finishQuiz({ attemptId: selected.id });

    expect(selectedResult).toMatchObject({
      status: 'completed',
      scoring: { questionCount: 1, score: 1 }
    });
    expect((await learning.studySummary({ projectId: project.id })).retry).toBeNull();
    expect(await learning.attempt(selected.id)).toStrictEqual(selectedResult);
    const disposable = await learning.startQuiz({ versionId: version.id });
    const selections = () =>
      [s.material_quiz_attempt_questions, s.material_quiz_attempt_choices].map(
        (table) => db.select().from(table).where(eq(table.attempt_id, disposable.id)).all().length
      );

    expect(selections()[1]).toBeGreaterThan(0);
    db.delete(s.material_quiz_attempts).where(eq(s.material_quiz_attempts.id, disposable.id)).run();
    expect(selections()).toStrictEqual([0, 0]);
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
  }
);

test.server.stable(
  'daily allowance limits new cards and review schedules persist',
  async ({ feature, expect }) => {
    const { host, db, learning } = await openLearning(feature);
    const settings = await host.use(Settings);
    const project = insertProject(db, 'P');
    const material = insertMaterial(db, 'flashcards', 'Deck', project.id);
    const version = insertVersion(db, material.id, 'flashcards');

    db.insert(s.material_flashcard_versions)
      .values({ version_id: version.id, material_id: material.id })
      .run();

    for (let i = 0; i < 2; i++) {
      const card = db
        .insert(s.material_card_identities)
        .values({ material_id: material.id })
        .returning()
        .get();

      db.insert(s.material_flashcard_entries)
        .values({
          version_id: version.id,
          material_id: material.id,
          card_id: card.id,
          position: BigInt(i),
          front: 'front',
          back: 'back'
        })
        .run();
    }

    publish(db, version.id);
    db.insert(s.preferences).values({ scope: 'review', key: 'newCardsPerDay', value: '1' }).run();
    const due = async () =>
      (await learning.dueCards({ projectId: project.id, limit: 10 })).items.length;
    const dueCards = async () =>
      (await learning.materialProgress({ materialIds: [material.id] }))[0]?.dueCards;
    const archive = (archivedAt: bigint | null) =>
      db
        .update(s.materials)
        .set({ archived_at: archivedAt })
        .where(eq(s.materials.id, material.id))
        .run();
    const page = await learning.dueCards({ projectId: project.id, limit: 10 });

    expect(page.items).toHaveLength(1);
    expect(await learning.studySummary({ projectId: project.id })).toStrictEqual({
      dueToday: 1,
      lastStudiedAt: null,
      retry: null
    });
    await settings.saveReviewSettings({ newCardsPerDay: 2 });
    expect(await due()).toBe(2);
    expect(await dueCards()).toBe(2);
    archive(2n);
    expect(await dueCards()).toBe(0);
    archive(null);
    await settings.saveReviewSettings({ newCardsPerDay: 1 });
    expect(await learning.materialProgress({ materialIds: [material.id] })).toStrictEqual([
      { materialId: material.id, items: 2, lastAttempt: null, dueCards: 1 }
    ]);
    const cardId = page.items[0]!.snapshot.card_id;

    await learning.reviewCard({ versionId: version.id, cardId, rating: 'good' });
    expect((await learning.card({ versionId: version.id, cardId })).schedule?.reps).toBe(1n);
    expect(
      (await learning.reviewHistory({ versionId: version.id, cardId, limit: 10 })).items
    ).toHaveLength(1);
    expect(await due()).toBe(0);
    expect(await dueCards()).toBe(0);
    const studied = await learning.studySummary({ projectId: project.id });

    expect(studied.dueToday).toBe(0);
    expect(studied.lastStudiedAt).not.toBeNull();
  }
);

test.server.stable(
  'practice starts idempotently with two captured pending slots',
  async ({ feature, expect }) => {
    const { host, db, learning } = await openLearning(feature);
    const materials = await host.use(Materials);
    const notes = await host.use(Notes);
    const project = insertProject(db, 'Practice');
    const doc = await (
      await host.use(Pages)
    ).create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      projectId: project.id,
      title: 'Document',
      document: {
        blocks: [plainBlock('paragraph', 'Study', { type: 'authored' })],
        meta: {
          extractor: null,
          extractorVersion: 1,
          provider: null,
          durationMs: null,
          pageCount: null,
          refiners: [],
          waitingFor: [],
          corrected: false,
          omissions: []
        }
      }
    });
    const inputs = [{ kind: 'page' as const, versionId: doc.version!.id }];
    const first = await learning.startPractice({ projectId: project.id, inputs });
    const second = await learning.startPractice({ projectId: project.id, inputs });
    const slotId = first.slots[0]!.slotId;

    expect(first.epoch).toBe(second.epoch);
    db.update(s.learning_practice_slots)
      .set({ failure_kind: 'config' })
      .where(eq(s.learning_practice_slots.id, slotId))
      .run();
    expect((await learning.practice({ projectId: project.id })).slots[0]).toMatchObject({
      status: 'failed',
      failureKind: 'config'
    });
    expect(await learning.retryPracticeQuestion({ slotId })).toMatchObject({
      status: 'pending',
      slotId
    });
    await learning.retryPracticeQuestion({ slotId });
    expect(first.slots.map((slot) => slot.kind)).toStrictEqual(['choice', 'choice']);
    expect(first.slots.map((slot) => slot.slotId)).toStrictEqual(
      second.slots.map((slot) => slot.slotId)
    );
    expect(
      db
        .select()
        .from(s.workflowEvents)
        .all()
        .filter((event) => event.type === 'PracticeSlotRequested')
    ).toHaveLength(3);
    expect(await learning.stopPractice({ projectId: project.id })).toMatchObject({
      enabled: false,
      slots: []
    });
    await materials.openGenerationScope({ scopeId: first.epoch!, projectId: project.id });
    await expect(
      materials.requestMaterialGenerationOnce({
        requestId: slotId,
        request: {
          projectId: project.id,
          title: 'Question',
          kind: 'quiz',
          inputs,
          scopeId: first.epoch!,
          questionSpec: { count: 1, kind: 'choice' }
        }
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const restarted = await learning.startPractice({ projectId: project.id, inputs });

    expect(restarted.epoch).not.toBe(first.epoch);
    expect(restarted.slots).toHaveLength(2);
    await learning.stopPractice({ projectId: project.id });
    const note = await notes.createUntitledNote({ project: project.id });
    const observation = await notes.postMessage({
      noteId: note.id,
      text: 'Notebook evidence for the active slot',
      requestReply: false
    });
    const input = await notes.captureStudyEvidence({ noteId: note.id, projectId: project.id });

    expect(
      (await learning.startPractice({ projectId: project.id, inputs: [input] })).slots
    ).toHaveLength(2);
    await expect(notes.deleteNote(note.id)).rejects.toMatchObject({
      resource: 'note_practice_evidence'
    });
    await expect(notes.deleteMessage(observation.id)).rejects.toBeDefined();
    await learning.stopPractice({ projectId: project.id });
    await notes.deleteNote(note.id);
  }
);
