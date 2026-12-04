import { Inject, Module } from '@nestjs/common';
import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import { sourceIdSchema } from '@study/contracts';
import type { WorkflowEvent } from '@study/contracts';
import { eq, workflowReceipts } from '@study/db';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '../database/database.service.ts';
import {
  openCoreApp,
  removeDatabase,
  temporaryDatabase
} from '../workflows/testing/open-core-app.ts';
import type { CoreApp } from '../workflows/testing/open-core-app.ts';
import { WorkflowControlService } from '../workflows/workflow-control.service.ts';
import { eventOf } from './event-codec.ts';
import type { OutboxInput } from './event-codec.ts';
import {
  OutboxDispatcher,
  triggeredExecutionId,
  validateTriggerGraph
} from './outbox-dispatcher.service.ts';
import { OutboxService } from './outbox.service.ts';
import { StartsOn } from './starts-on.decorator.ts';

const SEEN = Symbol('SEEN');

const trigger = { subscription: 'testing/source-cleanup', workflowVersion: 1 };

@StartsOn('SourceDeleted', trigger)
@Workflow('testing.source-cleanup')
class SourceCleanupWorkflow {
  constructor(@Inject(SEEN) private readonly seen: bigint[]) {}

  async run(ctx: WorkflowContext, input: OutboxInput): Promise<string> {
    const event = eventOf(input);

    if (event.type !== 'SourceDeleted') throw new TypeError(`Unexpected ${event.type}`);

    await ctx.step('forget', () => {
      this.seen.push(event.sourceId);
    });

    return `forgot ${event.sourceId}`;
  }
}

@Module({ providers: [{ provide: SEEN, useValue: [] }, SourceCleanupWorkflow] })
class CleanupModule {}

/** A source id beyond the safe integer range proves the payload keeps bigint precision. */
function deleted(eventId: string): WorkflowEvent {
  return {
    type: 'SourceDeleted',
    eventId,
    causationId: null,
    correlationId: `correlation-${eventId}`,
    inputVersion: 1,
    depth: 0,
    sourceId: sourceIdSchema.parse(9007199254740993n)
  };
}

const paths: string[] = [];

const apps: CoreApp[] = [];

async function open(imports: Parameters<typeof openCoreApp>[1], path = temporaryDatabase()) {
  const app = await openCoreApp(path, imports);

  if (!paths.includes(path)) paths.push(path);

  apps.push(app);

  return app;
}

function emit(app: CoreApp, event: WorkflowEvent, fail = false): void {
  app.get(DatabaseService).transaction([], (tx) => {
    app.get(OutboxService).emit(tx, event);

    if (fail) throw new Error('Rolled back');
  });
}

function receipts(app: CoreApp, eventId: string) {
  return app
    .get(DatabaseService)
    .read((tx) =>
      tx.orm.select().from(workflowReceipts).where(eq(workflowReceipts.eventId, eventId)).all()
    );
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await Promise.all(paths.splice(0).map(removeDatabase));
});

describe('OutboxDispatcher', () => {
  test('a committed event starts its workflow once; a rolled-back event starts nothing', async () => {
    const app = await open([CleanupModule]);
    const control = app.get(WorkflowControlService);
    const id = triggeredExecutionId(deleted('committed'), trigger);

    expect(() => emit(app, deleted('rolled-back'), true)).toThrow('Rolled back');
    emit(app, deleted('committed'));
    await app.get(OutboxDispatcher).dispatch();

    await expect(control.result(id)).resolves.toBe('forgot 9007199254740993');
    expect(receipts(app, 'committed')).toEqual([
      expect.objectContaining({ executionId: id, subscription: trigger.subscription })
    ]);
    expect(receipts(app, 'rolled-back')).toEqual([]);
    expect(
      (await control.list({ workflow: 'testing.source-cleanup' })).map((run) => run.id)
    ).toEqual([id]);
  });

  test('an event committed while nothing subscribed is delivered when the subscriber starts', async () => {
    const writer = await open([]);

    emit(writer, deleted('waiting'));
    expect(receipts(writer, 'waiting')).toEqual([]);
    await writer.close();

    const reader = await open([CleanupModule], writer.path);
    const id = triggeredExecutionId(deleted('waiting'), trigger);

    await expect(reader.get(WorkflowControlService).result(id)).resolves.toBe(
      'forgot 9007199254740993'
    );
    expect(receipts(reader, 'waiting')).toHaveLength(1);
  });

  test('trigger graphs reject cycles', () => {
    expect(() =>
      validateTriggerGraph([
        { event: 'SourceDeleted', emits: ['SourceProjectChanged'] },
        { event: 'SourceProjectChanged', emits: ['SourceDeleted'] }
      ])
    ).toThrow('cycle');
  });
});
