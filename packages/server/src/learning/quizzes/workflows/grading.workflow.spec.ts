import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterEach, assert, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import * as s from '#core/database/index';
import { eq, sql } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { OutboxService } from '#core/outbox/outbox.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import type { WorkflowEvent } from '../../../api/events.ts';
import type { QuizAttemptId } from '../../../api/ids.ts';
import { MaterialsService } from '../../../materials/materials.service.ts';
import { ProjectsService } from '../../../projects/projects.service.ts';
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
          tx.orm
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
        tx.orm
          .update(s.material_quiz_responses)
          .set(change)
          .where(eq(s.material_quiz_responses.attempt_id, attemptId))
          .run()
      );
    },
    async exec(statement: string) {
      await database.transaction(['learning'], async (tx) => tx.orm.run(sql.raw(statement)));
    },
    async response() {
      return database.read(async (tx) => tx.orm.select().from(s.material_quiz_responses).get());
    }
  };
}

describe('GradingWorkflow', () => {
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
    const material = await app.get(MaterialsService).create({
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
    const version = material.version;

    assert(version.kind === 'quiz', 'expected a quiz');

    let host = services(app);
    const attempt = await host.learning.startQuiz({ versionId: version.id });
    const ids = { attemptId: attempt.id, questionId: version.content.questions[0]!.id };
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
