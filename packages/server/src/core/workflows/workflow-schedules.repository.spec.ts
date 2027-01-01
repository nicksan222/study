import { Module } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Workflow, WorkflowSchedules, WorkflowStorage, WorkflowWorker } from '@nestjs/workflows';
import type { WorkflowContext, WorkflowScheduleSave } from '@nestjs/workflows';
import { expect, test } from 'vite-plus/test';

import { Clock } from '#core/clock';
import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { WorkflowControlService } from './workflow-control.service.ts';
import type { WorkflowEngineModuleOptions } from './workflow-engine.module-definition.ts';

@Workflow('testing.scheduled-review')
class ScheduledReviewWorkflow {
  async run(context: WorkflowContext, input: { deck: string }) {
    return { deck: input.deck, at: context.schedule?.at };
  }
}

@Module({ providers: [ScheduledReviewWorkflow] })
class ReviewModule {}

class ScheduleClock extends Clock {
  constructor(public time: number) {
    super();
  }

  override now(): number {
    return this.time;
  }
}

async function open(
  path: string,
  imports: Type[] = [],
  clock?: Clock,
  workflows?: WorkflowEngineModuleOptions
) {
  const builder = Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(path),
      WorkflowTestingModule.forRoot(workflows),
      ...imports
    ]
  });

  if (clock) builder.overrideProvider(Clock).useValue(clock);

  const module = await builder.compile();

  await module.init();

  return module;
}

test('Nest runs a saved cron occurrence once after reopening the database', async () => {
  const path = temporaryDatabase();
  const opensAt = Date.parse('2026-03-20T07:59:59Z');
  const dueAt = Date.parse('2026-03-20T08:00:00Z');
  const clock = new ScheduleClock(opensAt);
  let app = await open(path, [ReviewModule], clock, { worker: { enabled: false } });

  try {
    expect(app.get(WorkflowControlService).workersRunning()).toBe(false);
    const saved = await app.get(WorkflowSchedules).upsert('daily-review', {
      workflow: ScheduledReviewWorkflow,
      cron: '0 9 * * *',
      tz: 'Europe/Rome',
      input: { deck: 'cells' }
    });

    expect(saved.nextAt).toBe(dueAt);
    await app.close();

    clock.time = dueAt;
    app = await open(path, [ReviewModule], clock, { worker: false });
    const worker = app.get(WorkflowWorker);
    const control = app.get(WorkflowControlService);

    expect(control.workersRunning()).toBe(false);
    expect(await worker.drain()).toBe(1);
    expect(await worker.drain()).toBe(0);
    const runs = await control.list({ workflow: 'testing.scheduled-review' });

    expect(runs).toMatchObject([{ scheduleId: 'daily-review', scheduledAt: dueAt }]);
    await expect(control.result(runs[0]!.id)).resolves.toEqual({ deck: 'cells', at: dueAt });
  } finally {
    await app.close();
    await removeDatabase(path);
  }
});

test('persists schedule revisions and fences writes from an expired claim', async () => {
  const path = temporaryDatabase();
  let app = await open(path);
  const definition: WorkflowScheduleSave = {
    id: 'daily',
    workflow: 'review',
    declared: true,
    spec: { every: 10 },
    input: { deck: 'cells' },
    paused: false,
    wakeAt: 10,
    state: { count: 0 },
    expectRevision: null,
    releaseLease: false,
    now: 1
  };

  try {
    let store = app.get(WorkflowStorage).source;
    const saved = await store.saveSchedule(definition);

    expect(saved).toMatchObject({ revision: 1, input: definition.input, spec: definition.spec });
    expect(await store.saveSchedule(definition)).toBeNull();

    await app.close();
    app = await open(path);
    store = app.get(WorkflowStorage).source;
    expect(await store.getSchedule('daily')).toEqual(saved);
    expect(await store.listSchedules({ workflow: 'other', offset: 0, limit: 1 })).toEqual([]);
    expect(await store.listSchedules({ declared: true, offset: 0, limit: 1 })).toEqual([saved]);

    const claim = {
      owner: 'first',
      token: 'first-lease',
      now: 10,
      leaseUntil: 15,
      limit: 1,
      workflows: ['review']
    };
    const next = { ...claim, owner: 'second', token: 'second-lease', now: 16, leaseUntil: 20 };

    expect(await store.claimSchedules(claim)).toMatchObject([{ id: 'daily', leaseOwner: 'first' }]);
    expect(await store.claimSchedules({ ...next, now: 15 })).toEqual([]);
    expect(await store.claimSchedules(next)).toMatchObject([{ id: 'daily', leaseOwner: 'second' }]);

    const write = { now: 17, state: { count: 1 }, wakeAt: null, release: true };

    expect(await store.writeSchedule('daily', claim.token, write)).toBe(false);
    expect(await store.writeSchedule('daily', next.token, write)).toBe(true);
    expect(await store.getSchedule('daily')).toMatchObject({
      revision: 2,
      state: write.state,
      wakeAt: null,
      leaseUntil: null
    });
    expect(await store.deleteSchedule('daily', 1)).toBe(false);
    expect(await store.deleteSchedule('daily', 2)).toBe(true);
    expect(await store.getSchedule('daily')).toBeNull();
  } finally {
    await app.close();
    await removeDatabase(path);
  }
});

test('a schedule abandoned by a killed process is due again on reopening', async () => {
  const path = temporaryDatabase();
  let app = await open(path);

  try {
    let store = app.get(WorkflowStorage).source;

    await store.saveSchedule({
      id: 'daily',
      workflow: 'review',
      declared: true,
      spec: { every: 10 },
      input: { deck: 'cells' },
      paused: false,
      wakeAt: 10,
      state: { count: 0 },
      expectRevision: null,
      releaseLease: false,
      now: 1
    });

    const abandoned = {
      owner: 'killed',
      token: 'killed-lease',
      now: 10,
      leaseUntil: 30,
      limit: 1,
      workflows: ['review']
    };
    const next = { ...abandoned, owner: 'next', token: 'next-lease', now: 11, leaseUntil: 31 };

    expect(await store.claimSchedules(abandoned)).toHaveLength(1);
    // Closing releases only what the worker claimed, so this lease stays as a kill leaves it.
    await app.close();
    app = await open(path);
    store = app.get(WorkflowStorage).source;

    expect(await store.claimSchedules(next)).toMatchObject([
      { id: 'daily', leaseOwner: 'next', revision: 1, wakeAt: 10, state: { count: 0 } }
    ]);
    expect(await store.claimSchedules({ ...next, token: 'late-lease' })).toEqual([]);
    expect(
      await store.writeSchedule('daily', abandoned.token, {
        now: 12,
        state: { count: 1 },
        wakeAt: null,
        release: true
      })
    ).toBe(false);
  } finally {
    await app.close();
    await removeDatabase(path);
  }
});
