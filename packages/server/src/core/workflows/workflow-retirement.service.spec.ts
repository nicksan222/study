import { Inject, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import type { WorkflowEvent } from '#api/events';
import { sourceIdSchema } from '#api/ids';
import { DatabaseService } from '#core/database';
import { encodeEvent, triggeredExecutionId, StartsOn, OutboxService } from '#core/outbox';
import { workflowEvents, workflow_instances } from '#schema';
import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import type { AgentRunOwner } from './agent-progress.service.ts';
import { WorkflowControlService } from './workflow-control.service.ts';
import { WorkflowRetirementService } from './workflow-retirement.service.ts';

/** Shared with the workflow, standing in for a step that publishes until released. */
class Publication {
  readonly entered = Promise.withResolvers<number>();
  readonly released = Promise.withResolvers<void>();
}

const PUBLICATION = Symbol('PUBLICATION');

const purge = { subscription: 'testing/source-purge', version: 1 };

function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

@StartsOn('SourceDeleted', purge)
@Workflow('testing.source-purge')
class SourcePurgeWorkflow {
  constructor(@Inject(PUBLICATION) private readonly publication: Publication) {}

  async run(ctx: WorkflowContext): Promise<void> {
    await ctx.step(
      'publish',
      ({ attempt, signal }) => {
        this.publication.entered.resolve(attempt);

        return Promise.race([this.publication.released.promise, aborted(signal)]);
      },
      { retry: false }
    );
    await ctx.step('confirm', () => undefined);
  }
}

function fixture(publication: Publication) {
  @Module({ providers: [{ provide: PUBLICATION, useValue: publication }, SourcePurgeWorkflow] })
  class FixtureModule {}

  return FixtureModule;
}

function deleted(eventId: string, correlationId: string) {
  return {
    type: 'SourceDeleted' as const,
    eventId,
    causationId: null,
    correlationId,
    inputVersion: 1,
    depth: 0,
    sourceId: sourceIdSchema.parse(7n)
  };
}

const paths: string[] = [];

const apps: TestingModule[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await Promise.all(paths.splice(0).map(removeDatabase));
});

/** Opens an application, commits `event`, and waits until its run is inside `publish`. */
async function publishing(event: WorkflowEvent) {
  const publication = new Publication();
  const path = temporaryDatabase();
  const app = await Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(path),
      WorkflowTestingModule.forRoot(),
      fixture(publication)
    ]
  }).compile();

  await app.init();

  paths.push(path);
  apps.push(app);

  const database = app.get(DatabaseService);

  await database.transaction([], (tx) => app.get(OutboxService).emit(tx, event));

  const attempt = await publication.entered.promise;
  const owner: AgentRunOwner = {
    instanceId: triggeredExecutionId(event, purge),
    step: 'publish',
    attempt
  };
  const assertActive = async (candidate: AgentRunOwner) =>
    database.transaction([], (tx) =>
      app.get(WorkflowRetirementService).assertActive(tx, candidate)
    );
  const emit = async (next: WorkflowEvent) =>
    database.transaction([], (tx) => app.get(OutboxService).emit(tx, next));

  return { app, database, publication, owner, assertActive, emit };
}

const fenced = expect.objectContaining({ kind: 'cancelled' });

describe('WorkflowRetirementService', () => {
  test('only the live attempt of the step may publish', async () => {
    const { owner, assertActive } = await publishing(deleted('live', 'correlation-live'));

    expect(async () => assertActive(owner)).not.toThrow();
    await expect(assertActive({ ...owner, attempt: owner.attempt + 1 })).rejects.toThrow(fenced);
    await expect(assertActive({ ...owner, step: 'review' })).rejects.toThrow(fenced);
    await expect(assertActive({ ...owner, instanceId: 'missing' })).rejects.toThrow(fenced);
  });

  test('cancellation prevents publication', async () => {
    const { app, owner, assertActive } = await publishing(deleted('cancel', 'correlation-cancel'));

    await app.get(WorkflowControlService).cancel(owner.instanceId);

    await expect(assertActive(owner)).rejects.toThrow(fenced);
  });

  test('a retired correlation fences its runs, refuses its events and loses its content', async () => {
    const event = deleted('retire', 'correlation-retire');
    const { app, database, publication, owner, assertActive, emit } = await publishing(event);
    const retirement = app.get(WorkflowRetirementService);

    const completedRuns = [
      deleted('completed-match', event.correlationId),
      { ...event, eventId: 'other-type', type: 'SourceProjectChanged' as const },
      deleted('other-correlation', 'other')
    ].map((startedBy) => ({
      id: startedBy.eventId,
      workflow: 'testing.source-purge',
      version: 1,
      status: 'completed' as const,
      input: JSON.stringify({ event: encodeEvent(startedBy) }),
      signal_cursor: 0,
      created_at: 0,
      updated_at: 0
    }));

    await database.transaction([], (tx) =>
      tx.insert(workflow_instances).values(completedRuns).run()
    );

    const retired = await database.transaction(['workflows'], (tx) =>
      retirement.retire(tx, [event.correlationId], ['SourceDeleted'])
    );

    expect(retired.toSorted()).toEqual(['completed-match', owner.instanceId].toSorted());
    await expect(assertActive(owner)).rejects.toThrow(fenced);
    await expect(emit(deleted('again', event.correlationId))).rejects.toThrow(fenced);

    const retried = await database.transaction(['workflows'], (tx) =>
      retirement.retire(tx, [event.correlationId], ['SourceDeleted'])
    );

    expect(retried.toSorted()).toEqual(retired.toSorted());

    const control = app.get(WorkflowControlService);

    await expect(control.terminate(owner.instanceId)).resolves.toMatchObject({ accepted: true });
    publication.released.resolve();
    await expect(control.result(owner.instanceId)).rejects.toThrow();

    await database.transaction(['workflows'], (tx) => retirement.scrub(tx, [event.correlationId]));

    const [stored, run] = await database.transaction([], async (tx) => [
      await tx
        .select({ payload: workflowEvents.payload })
        .from(workflowEvents)
        .where(eq(workflowEvents.eventId, event.eventId))
        .get(),
      await tx
        .select({ input: workflow_instances.input })
        .from(workflow_instances)
        .where(eq(workflow_instances.id, owner.instanceId))
        .get()
    ]);

    expect(stored?.payload).toBe('{}');
    expect(run?.input).toBeNull();
  });

  test('a copy forgets the events and runs of a type, even retired ones, and nothing else', async () => {
    const event = deleted('forget', 'correlation-forget');
    const { app, database, publication, emit } = await publishing(event);
    const retirement = app.get(WorkflowRetirementService);

    await emit({ ...event, eventId: 'kept', correlationId: 'kept', type: 'SourceProjectChanged' });
    await database.transaction(['workflows'], (tx) =>
      retirement.retire(tx, [event.correlationId], ['SourceDeleted'])
    );
    publication.released.resolve();
    await database.transaction([], (tx) => retirement.forget(tx, ['SourceDeleted']));

    const left = await database.transaction([], async (tx) => ({
      events: await tx.select({ id: workflowEvents.eventId }).from(workflowEvents).all(),
      runs: await tx.select().from(workflow_instances).all()
    }));

    expect(left).toEqual({ events: [{ id: 'kept' }], runs: [] });
  });
});
