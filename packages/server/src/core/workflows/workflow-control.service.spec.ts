import { Inject, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { NonRetryableStepError, Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { StudyError } from '../../api/errors.ts';
import { agentRunIdSchema } from '../../workflows/dto/agent-progress.dto.ts';
import { executionIdSchema } from '../../workflows/entities/execution.entity.ts';
import { AgentProgressService } from './agent-progress.service.ts';
import { WorkflowControlService } from './workflow-control.service.ts';

/** Shared by every application a test opens, standing in for the outside world. */
class World {
  prepared = 0;
  attempts = 0;
  blocking = true;
  failing = true;
  followed = 0;
  readonly entered = Promise.withResolvers<void>();
  readonly gate = Promise.withResolvers<void>();
}

const WORLD = Symbol('WORLD');

function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

@Workflow('testing.durable')
class DurableWorkflow {
  constructor(@Inject(WORLD) private readonly world: World) {}

  async run(ctx: WorkflowContext, input: { readonly topic: string }): Promise<string> {
    const prepared = await ctx.step('prepare', () => {
      this.world.prepared++;

      return input.topic.toUpperCase();
    });

    return ctx.step(
      'finish',
      async ({ signal }) => {
        this.world.attempts++;
        this.world.entered.resolve();

        if (this.world.blocking) await aborted(signal);

        if (this.world.failing) throw new NonRetryableStepError('Not ready yet');

        return `${prepared} done`;
      },
      { retry: false }
    );
  }
}

@Workflow('testing.gated')
class GatedWorkflow {
  constructor(@Inject(WORLD) private readonly world: World) {}

  async run(ctx: WorkflowContext): Promise<void> {
    await ctx.step('wait', () => {
      this.world.entered.resolve();

      return this.world.gate.promise;
    });
    await ctx.step('follow', () => {
      this.world.followed++;
    });
  }
}

@Workflow('testing.reporting')
class ReportingWorkflow {
  constructor(private readonly progress: AgentProgressService) {}

  async run(ctx: WorkflowContext): Promise<void> {
    await ctx.step('answer', async ({ attempt }) => {
      const owner = { instanceId: ctx.workflowId, step: 'answer', attempt };
      const report = async (event: Parameters<AgentProgressService['observe']>[1]['event']) =>
        this.progress.observe(owner, {
          runId: agentRunIdSchema.parse(`${ctx.workflowId}:answer`),
          agentId: 'tutor',
          mode: 'text',
          event
        });

      await report({ type: 'start' });
      await report({ type: 'text-delta', text: 'Hello' });
      await report({ type: 'text-delta', text: ' there' });
      await report({ type: 'complete' });
    });
  }
}

@Workflow('testing.refused')
class RefusedWorkflow {
  async run(ctx: WorkflowContext): Promise<void> {
    await ctx.step('check', () => undefined);

    throw new StudyError('auth', 'Sign in to continue');
  }
}

@Workflow('testing.misconfigured')
class MisconfiguredWorkflow {
  constructor(@Inject(WORLD) private readonly world: World) {}

  async run(ctx: WorkflowContext): Promise<void> {
    await ctx.step('configure', () => {
      this.world.attempts += 1;

      throw new StudyError('config', 'Choose a model first');
    });
  }
}

function fixture(world: World) {
  @Module({
    providers: [
      { provide: WORLD, useValue: world },
      DurableWorkflow,
      GatedWorkflow,
      MisconfiguredWorkflow,
      RefusedWorkflow,
      ReportingWorkflow
    ]
  })
  class FixtureModule {}

  return FixtureModule;
}

const paths: string[] = [];

const apps: TestingModule[] = [];

async function open(world: World, path = temporaryDatabase()) {
  const app = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(path), WorkflowTestingModule.forRoot(), fixture(world)]
  }).compile();

  await app.init();

  if (!paths.includes(path)) paths.push(path);

  apps.push(app);

  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await Promise.all(paths.splice(0).map(removeDatabase));
});

describe('WorkflowControlService', () => {
  test('a run interrupted by shutdown resumes from its journal on the same database', async () => {
    const world = new World();
    const path = temporaryDatabase();
    const first = await open(world, path);
    const { id } = await first
      .get(WorkflowControlService)
      .start(DurableWorkflow, { topic: 'cells' });

    await world.entered.promise;
    await first.close();
    apps.splice(apps.indexOf(first), 1);
    world.blocking = false;
    world.failing = false;

    const second = await open(world, path);
    const control = second.get(WorkflowControlService);

    await expect(control.result(id)).resolves.toBe('CELLS done');
    expect(world).toMatchObject({ prepared: 1, attempts: 2 });
    expect((await control.status(id)).journal.map((entry) => [entry.name, entry.status])).toEqual([
      ['prepare', 'completed'],
      ['finish', 'completed']
    ]);
  });

  test('cancel ends a run before its next step and cannot be retried', async () => {
    const world = new World();
    const control = (await open(world)).get(WorkflowControlService);
    const { id } = await control.start(GatedWorkflow, undefined);

    await world.entered.promise;
    await expect(control.cancel(id, 'Stopped by the learner')).resolves.toMatchObject({
      accepted: true
    });
    world.gate.resolve();

    await expect(control.result(id)).rejects.toThrow();
    expect((await control.status(id)).status).toBe('cancelled');
    expect(world.followed).toBe(0);
    await expect(control.retry(id)).rejects.toMatchObject({ kind: 'invalid_input' });
  });

  test('retry repeats only the failed step of a failed run', async () => {
    const world = new World();

    world.blocking = false;
    const control = (await open(world)).get(WorkflowControlService);
    const { id } = await control.start(DurableWorkflow, { topic: 'genes' });

    await expect(control.result(id)).rejects.toThrow('Not ready yet');
    expect((await control.status(id)).status).toBe('failed');

    world.failing = false;
    await control.retry(id);

    await expect(control.result(id)).resolves.toBe('GENES done');
    expect(world).toMatchObject({ prepared: 1, attempts: 2 });
    expect((await control.list({ workflow: 'testing.durable' })).map((run) => run.id)).toEqual([
      id
    ]);
  });

  test('a run failed by a domain error stores its kind as the error name', async () => {
    const control = (await open(new World())).get(WorkflowControlService);
    const { id } = await control.start(RefusedWorkflow, undefined);

    await expect(control.result(id)).rejects.toThrow('Sign in to continue');
    expect(await control.status(id)).toMatchObject({
      status: 'failed',
      error: { name: 'auth', message: 'Sign in to continue' }
    });
  });

  test('a domain error inside a step fails it once and keeps its kind', async () => {
    const world = new World();
    const control = (await open(world)).get(WorkflowControlService);
    const { id } = await control.start(MisconfiguredWorkflow, undefined);

    await expect(control.result(id)).rejects.toThrow('Choose a model first');
    expect(await control.status(id)).toMatchObject({
      status: 'failed',
      error: { name: 'config', message: 'Choose a model first' }
    });
    expect(world.attempts).toBe(1);
  });

  test('unknown runs surface as not_found', async () => {
    const control = (await open(new World())).get(WorkflowControlService);

    await expect(control.status('missing')).rejects.toMatchObject({ kind: 'not_found' });
    await expect(control.cancel('missing')).rejects.toMatchObject({ kind: 'not_found' });
  });

  test('agent progress is readable after the run and closed for stale reporters', async () => {
    const app = await open(new World());
    const control = app.get(WorkflowControlService);
    const progress = app.get(AgentProgressService);
    const { id } = await control.start(ReportingWorkflow, undefined);

    await control.result(id);

    const [run] = await progress.snapshot({ executionId: executionIdSchema.parse(id) });

    expect(run).toMatchObject({
      runId: `${id}:answer`,
      executionId: id,
      executionStatus: 'completed',
      status: 'completed',
      text: 'Hello there',
      revision: 3n,
      usage: { input: 0, output: 0, requests: 0 }
    });
    await expect(
      progress.observe(
        { instanceId: id, step: 'answer', attempt: 1 },
        {
          runId: agentRunIdSchema.parse(`${id}:answer`),
          agentId: 'tutor',
          mode: 'text',
          event: { type: 'text-delta', text: '!' }
        }
      )
    ).rejects.toThrow(expect.objectContaining({ kind: 'cancelled' }));
  });
});
