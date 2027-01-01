import { FakeModel, overrideModels, providerError } from '@nestjs/ai/testing';
import { WorkflowEvents } from '@nestjs/workflows';
import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { eq, sql } from 'drizzle-orm';
import { filter, firstValueFrom } from 'rxjs';
import { afterEach, assert, describe, expect, test } from 'vite-plus/test';

import type { WorkflowEvent } from '#api/events';
import type { QuizAttemptId } from '#api/ids';
import { DatabaseService } from '#core/database';
import { OutboxDispatcher, OutboxService } from '#core/outbox';
import { WorkflowControlService } from '#core/workflows';
import { MaterialsService } from '#materials';
import { ProjectsService } from '#projects';
import * as s from '#schema';

import { LearningService } from '../../learning.service.ts';

const apps: TestApp[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

/** A test clock that, while `stride` is set, moves forward on every read so step retries fall due. */
class SteppingClock extends TestClock {
  stride = 0;

  override now(): number {
    const now = super.now();

    this.adjust(this.stride);

    return now;
  }
}

function services(app: TestApp) {
  const database = app.get(DatabaseService);
  const outbox = app.get(OutboxService);
  const control = app.get(WorkflowControlService);

  return {
    database,
    control,
    learning: app.get(LearningService),
    /** The latest committed event of `type`. */
    async latest(type: WorkflowEvent['type']): Promise<WorkflowEvent> {
      const row = (
        await database.read(async (tx) =>
          tx
            .select()
            .from(s.workflowEvents)
            .orderBy(sql`rowid`)
            .all()
        )
      )
        .filter((event) => event.type === type)
        .at(-1);

      assert(row, `no ${type} event`);

      return outbox.decode(row.payload);
    },
    /** The id of the grading run the dispatcher started for `event`. */
    async run(event: WorkflowEvent): Promise<string> {
      await app.get(OutboxDispatcher).dispatch();
      const runs = await control.list({ workflow: 'learning.quiz-grading' });
      const run = runs.find(
        (instance) =>
          (instance.input as { event: { eventId: string } }).event.eventId === event.eventId
      );

      assert(run, `no grading run for ${event.eventId}`);

      return run.id;
    },
    /** Writes `change` straight onto the attempt's stored response. */
    async update(
      attemptId: QuizAttemptId,
      change: Partial<typeof s.material_quiz_responses.$inferInsert>
    ) {
      await database.transaction(['learning'], async (tx) =>
        tx
          .update(s.material_quiz_responses)
          .set(change)
          .where(eq(s.material_quiz_responses.attempt_id, attemptId))
          .run()
      );
    },
    async exec(statement: string) {
      await database.transaction(['learning'], async (tx) => tx.run(sql.raw(statement)));
    },
    async response() {
      return database.read(async (tx) => tx.select().from(s.material_quiz_responses).get());
    }
  };
}

/** Publishes a quiz with one written question. */
async function openQuiz(app: TestApp) {
  const { version } = await app.get(MaterialsService).create({
    title: 'Q',
    projectId: (await app.get(ProjectsService).create({ name: 'P' })).id,
    publish: true,
    content: {
      kind: 'quiz',
      questions: [
        { kind: 'open', prompt: 'Question', explanation: 'E', referenceAnswer: 'Reference' }
      ]
    }
  });

  assert(version.kind === 'quiz', 'expected a quiz');

  return { id: version.id, questionId: version.content.questions[0]!.id };
}

/** An attempt whose only written answer waits for a grade from `model`. */
async function submittedQuiz(model: FakeModel) {
  const clock = new SteppingClock(1_000_000_000);
  const app = await createTestApp({
    clock,
    configure: (builder) => overrideModels(builder, { medium: model })
  });

  apps.push(app);
  const { id: versionId, questionId } = await openQuiz(app);
  const host = services(app);
  const { id: attemptId } = await host.learning.startQuiz({ versionId });
  const submit = async (answer: string) => {
    await host.learning.answerQuestion({
      attemptId,
      questionId,
      answer: { type: 'open', answer }
    });

    return host.run(await host.latest('QuizAnswerSubmitted'));
  };

  return { ...host, app, clock, attemptId, submit };
}

describe('GradingWorkflow', () => {
  test('pauses while the provider is signed out and grades once it is connected', async () => {
    const model = new FakeModel([
      providerError(401),
      providerError(401),
      { object: { verdict: 'correct', feedback: 'Good' } }
    ]);
    const { app, attemptId, control, database, learning, submit } = await submittedQuiz(model);
    const suspended = firstValueFrom(
      app
        .get(WorkflowEvents)
        .events$.pipe(
          filter(
            (event) =>
              event.type === 'workflow-suspended' && event.workflow === 'learning.quiz-grading'
          )
        )
    );
    const run = await submit('answer');

    await learning.finishQuiz({ attemptId });
    await suspended;
    expect((await app.client.learning.attempt({ attemptId })).questions).toMatchObject([
      { grading: 'ungraded', score: null, configurationWaitReason: 'auth' }
    ]);

    await database.transaction([], (tx) => database.changed(tx, ['auth']));
    await control.result(run);

    const [question] = (await learning.attempt({ attemptId })).questions;

    expect(question).toMatchObject({ grading: 'graded', score: 1, feedback: 'Good' });
    expect(question).not.toHaveProperty('configurationWaitReason');
    expect((await control.status(run)).journal.map(({ name }) => name)).toEqual([
      'grade-answer',
      'configuration/1',
      'grade-answer/2',
      'wait-for-configuration/1',
      'configuration/2',
      'grade-answer/3',
      'publish-grade'
    ]);
  });

  test.each([
    { response: providerError(422), failureKind: 'invalid_input' },
    { response: providerError(429), failureKind: 'rate_limited' }
  ])('reports a grade that stopped with $failureKind', async ({ response, failureKind }) => {
    const model = new FakeModel();

    model.reply(response, response, response, response, response);
    const { attemptId, clock, control, learning, submit } = await submittedQuiz(model);

    clock.stride = 60_000;
    await expect(control.result(await submit('answer'))).rejects.toBeDefined();
    clock.stride = 0;
    await learning.finishQuiz({ attemptId });
    expect((await learning.attempt({ attemptId })).questions).toMatchObject([
      { grading: 'ungraded', score: null, failureKind }
    ]);
  });

  // Runs started before the configuration wait existed journaled nothing but `grade-answer`.
  test.each([
    { journaled: 'a grade', signedOut: false, calls: 1, added: ['publish-grade'] },
    {
      journaled: 'a signed-out provider',
      signedOut: true,
      calls: 3,
      added: ['configuration/1', 'grade-answer/2', 'publish-grade']
    }
  ])('resumes an older run that journaled $journaled', async ({ signedOut, calls, added }) => {
    const model = new FakeModel(signedOut ? [providerError(401), providerError(401)] : []);
    const grade = { object: { verdict: 'correct' as const, feedback: 'Good' } };
    const { app, attemptId, exec, submit, update } = await submittedQuiz(model);
    const stopped = firstValueFrom(
      app
        .get(WorkflowEvents)
        .events$.pipe(
          filter(
            (event) =>
              event.type === (signedOut ? 'workflow-suspended' : 'workflow-completed') &&
              event.workflow === 'learning.quiz-grading'
          )
        )
    );

    if (!signedOut) model.reply(grade);

    const run = await submit('answer');

    await stopped;
    await update(attemptId, { score: null, feedback: null });
    await exec(`DELETE FROM workflow_journal WHERE instance_id = '${run}' AND position > 1`);
    await exec(
      `UPDATE workflow_instances SET status = 'pending', output = NULL, custom_status = NULL, waits = '[]', wake_at = 0 WHERE id = '${run}'`
    );

    if (signedOut) model.reply(grade);

    const reopened = await app.reopen();

    apps.push(reopened);
    const host = services(reopened);

    await host.control.result(run);
    expect(model.calls).toHaveLength(calls);
    expect(await host.response()).toMatchObject({ score: 1, feedback: 'Good' });
    expect((await host.control.status(run)).journal.map(({ name }) => name)).toEqual([
      'grade-answer',
      ...added
    ]);
  });

  test('a replaced answer does not inherit the failure of the previous one', async () => {
    const model = new FakeModel([
      providerError(422),
      { object: { verdict: 'partly', feedback: 'Better' } }
    ]);
    const { attemptId, control, learning, submit } = await submittedQuiz(model);

    await expect(control.result(await submit('first'))).rejects.toBeDefined();
    await control.result(await submit('second'));

    const { questions } = await learning.finishQuiz({ attemptId });

    expect(questions).toMatchObject([{ grading: 'graded', score: 0.5 }]);
    expect(questions[0]).not.toHaveProperty('failureKind');
  });

  test('grades the latest submission once and fences stale, racing and edited answers', async () => {
    const model = new FakeModel();
    const prompts: string[] = [];
    const clock = new SteppingClock(1_000_000_000);
    const app = await createTestApp({
      clock,
      configure: (builder) => {
        overrideModels(builder, { medium: model });
      }
    });

    apps.push(app);
    const version = await openQuiz(app);

    let host = services(app);
    const attempt = await host.learning.startQuiz({ versionId: version.id });
    const ids = { attemptId: attempt.id, questionId: version.questionId };
    const submit = async (answer: string) => {
      await host.learning.answerQuestion({ ...ids, answer: { type: 'open', answer } });

      return host.latest('QuizAnswerSubmitted');
    };
    const expectGrade = (answer: string, verdict: 'partly' | 'correct', hold = false) => {
      prompts.push(JSON.stringify({ question: 'Question', reference: 'Reference', answer }));
      const called = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();

      model.reply(async () => {
        called.resolve();

        if (hold) await release.promise;

        return { object: { verdict, feedback: 'Good' } };
      });

      return { called: called.promise, release: release.resolve };
    };
    const expectModelPrompts = () => {
      expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual(
        prompts.map((prompt) => expect.stringContaining(prompt))
      );
    };

    // Only the latest of two identical answers reaches the model; its publication fails once.
    await host.exec(
      `CREATE TRIGGER fail_grade BEFORE UPDATE OF score ON material_quiz_responses WHEN NEW.score IS NOT NULL BEGIN SELECT RAISE(ABORT, 'publication unavailable'); END`
    );
    expectGrade('same', 'partly');
    clock.stride = 2_000;
    const stale = await submit('same');
    const current = await submit('same');
    const staleRun = await host.run(stale);
    const currentRun = await host.run(current);

    await expect(host.control.result(staleRun)).rejects.toBeDefined();
    await expect(host.control.result(currentRun)).rejects.toBeDefined();
    clock.stride = 0;
    expectModelPrompts();
    expect((await host.response())?.score).toBeNull();
    await host.exec('DROP TRIGGER fail_grade');
    await host.control.retry(currentRun);
    await host.control.result(currentRun);
    expect((await host.response())?.score).toBe(0.5);

    const reopened = await app.reopen();

    apps.push(reopened);
    host = services(reopened);
    await host.control.result(currentRun);
    expectModelPrompts();
    expect(await host.response()).toMatchObject({ score: 0.5, feedback: 'Good' });

    // A grade computed for an answer that was replaced meanwhile is never published.
    const racingGrade = expectGrade('racing', 'partly', true);
    const racing = await submit('racing');
    const racingRun = await host.run(racing);

    await racingGrade.called;
    expectGrade('newer', 'correct');
    const newerRun = await host.run(await submit('newer'));

    await host.control.result(newerRun);
    racingGrade.release();
    await expect(host.control.result(racingRun)).rejects.toBeDefined();
    expect(await host.response()).toMatchObject({ answer: 'newer', score: 1 });

    // A quiz finished before grading settles still receives the grade.
    expectGrade('finished', 'partly');
    const finished = await submit('finished');

    await host.learning.finishQuiz({ attemptId: attempt.id });
    expect(await host.control.result(await host.run(finished))).toMatchObject({
      status: 'completed',
      scoring: { score: 0.5 }
    });
    expectModelPrompts();

    for (const change of [{ score: 1 }, { answer: 'changed' }])
      await expect(host.update(attempt.id, change)).rejects.toThrow();

    await expect(
      host.learning.answerQuestion({ ...ids, answer: { type: 'open', answer: 'edited' } })
    ).rejects.toThrow(expect.objectContaining({ kind: 'invalid_input' }));
  });
});
