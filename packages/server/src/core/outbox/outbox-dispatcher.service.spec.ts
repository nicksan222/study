import { ConsoleLogger, Inject, Injectable, Module } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { Workflow } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import type { WorkflowEvent } from '../../api/events.ts';
import { sourceIdSchema } from '../../api/ids.ts';
import { DatabaseService } from '../database/database.service.ts';
import { eq, workflowEvents, workflowReceipts } from '../database/index.ts';
import { WorkflowControlService } from '../workflows/workflow-control.service.ts';
import { encodeEvent, eventOf } from './event-codec.ts';
import type { OutboxInput } from './event-codec.ts';
import {
  OutboxDispatcher,
  triggeredExecutionId,
  validateTriggerGraph
} from './outbox-dispatcher.service.ts';
import { OnOutboxEvent, StartsOn } from './outbox.decorators.ts';
import type { OutboxEventOf } from './outbox.decorators.ts';
import type { OutboxModuleOptions } from './outbox.module-definition.ts';
import { OutboxRepository } from './outbox.repository.ts';
import { OutboxService } from './outbox.service.ts';

const SEEN = Symbol('SEEN');

const LEDGER = Symbol('LEDGER');

const trigger = { subscription: 'testing/source-cleanup', version: 1 };

const handler = { subscription: 'testing/source-index', version: 1 };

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

/** Shared by every application a test opens, standing in for an outside index. */
class Ledger {
  readonly calls: string[] = [];
  failing = false;
  onForget?: (eventId: string) => void;
}

@Injectable()
class SourceIndex {
  constructor(@Inject(LEDGER) private readonly ledger: Ledger) {}

  @OnOutboxEvent('SourceDeleted', handler)
  forget(event: OutboxEventOf<'SourceDeleted'>): void {
    this.ledger.calls.push(`${event.eventId}:${event.sourceId}`);
    this.ledger.onForget?.(event.eventId);

    if (this.ledger.failing) throw new Error('Index offline');
  }

  @OnOutboxEvent('SourceProjectChanged', { subscription: 'testing/source-moved', version: 1 })
  moved(event: OutboxEventOf<'SourceProjectChanged'>): void {
    this.ledger.calls.push(event.eventId);
  }
}

function indexModule(ledger: Ledger) {
  @Module({
    providers: [
      { provide: LEDGER, useValue: ledger },
      SourceIndex,
      { provide: 'source-index', useExisting: SourceIndex }
    ]
  })
  class IndexModule {}

  return IndexModule;
}

/** A source id beyond the safe integer range proves the payload keeps bigint precision. */
function deleted(eventId: string): OutboxEventOf<'SourceDeleted'> {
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

const apps: TestingModule[] = [];

async function open(
  imports: Type[],
  path = temporaryDatabase(),
  options?: OutboxModuleOptions,
  logger?: ConsoleLogger
) {
  const builder = Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(path),
      WorkflowTestingModule.forRoot({}, options),
      ...imports
    ]
  });

  if (logger) builder.setLogger(logger);

  const app = await builder.compile();

  await app.init();

  if (!paths.includes(path)) paths.push(path);

  apps.push(app);

  return app;
}

function emit(app: TestingModule, event: WorkflowEvent, fail = false): void {
  app.get(DatabaseService).transaction([], (tx) => {
    app.get(OutboxService).emit(tx, event);

    if (fail) throw new Error('Rolled back');
  });
}

function receipts(app: TestingModule, eventId: string) {
  return app
    .get(DatabaseService)
    .read((tx) =>
      tx.orm.select().from(workflowReceipts).where(eq(workflowReceipts.eventId, eventId)).all()
    );
}

function storedEvents(app: TestingModule) {
  return app
    .get(DatabaseService)
    .read((tx) => tx.orm.select({ id: workflowEvents.eventId }).from(workflowEvents).all());
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await Promise.all(paths.splice(0).map(removeDatabase));
});

class CorruptBatchLogger extends ConsoleLogger {
  private lastRowErrors = 0;

  constructor(private readonly ledger: Ledger) {
    super();
  }

  override error(message: unknown, ...params: unknown[]): void {
    if (message === 'Outbox event c-corrupt cannot be decoded') {
      // Bound the old synchronous loop before dispatch reaches the other handler.
      if (++this.lastRowErrors > 1 && !this.ledger.calls.includes('moved'))
        throw new Error('The handler reread the same corrupt batch');
    }

    super.error(message, ...params);
  }
}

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
    const path = temporaryDatabase();
    const writer = await open([], path);

    emit(writer, deleted('waiting'));
    expect(receipts(writer, 'waiting')).toEqual([]);
    await writer.close();
    apps.splice(apps.indexOf(writer), 1);

    const reader = await open([CleanupModule], path);
    const id = triggeredExecutionId(deleted('waiting'), trigger);

    await expect(reader.get(WorkflowControlService).result(id)).resolves.toBe(
      'forgot 9007199254740993'
    );
    expect(receipts(reader, 'waiting')).toHaveLength(1);
  });

  test('a commit while an empty dispatch is settling still starts its workflow', async () => {
    const app = await open([CleanupModule]);
    const event = deleted('during-dispatch');
    const dispatcher = app.get(OutboxDispatcher);
    const empty = dispatcher.dispatch();

    queueMicrotask(() => emit(app, event));
    await empty;

    await expect.poll(() => receipts(app, event.eventId)).toHaveLength(1);
    const id = triggeredExecutionId(event, trigger);

    await expect(app.get(WorkflowControlService).result(id)).resolves.toBe(
      'forgot 9007199254740993'
    );
  });

  test('an appended event commits and rolls back with the caller transaction', async () => {
    const app = await open([]);

    expect(() => emit(app, deleted('rolled-back'), true)).toThrow('Rolled back');
    expect(storedEvents(app)).toEqual([]);
    emit(app, deleted('kept'));
    expect(storedEvents(app)).toEqual([{ id: 'kept' }]);

    const [stored] = app
      .get(DatabaseService)
      .read((tx) => tx.orm.select({ payload: workflowEvents.payload }).from(workflowEvents).all());
    const outbox = app.get(OutboxService);

    expect(outbox.decode(stored!.payload)).toStrictEqual(deleted('kept'));
    expect(() => outbox.decode('{')).toThrow(expect.objectContaining({ kind: 'invalid_input' }));
    expect(() => emit(app, { ...deleted('invalid'), inputVersion: 0 })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
  });

  test('a handler is called again after a failure and a restart, until it succeeds', async () => {
    const ledger = new Ledger();

    ledger.failing = true;
    const path = temporaryDatabase();
    const first = await open([indexModule(ledger)], path);

    emit(first, deleted('flaky'));
    await first.get(OutboxDispatcher).dispatch();
    expect(ledger.calls).toEqual(['flaky:9007199254740993']);
    expect(receipts(first, 'flaky')).toEqual([]);
    const scheduler = first.get(SchedulerRegistry);

    expect(scheduler.getTimeouts()).toHaveLength(1);
    await first.close();
    apps.splice(apps.indexOf(first), 1);
    expect(scheduler.getTimeouts()).toEqual([]);

    ledger.failing = false;
    const second = await open([indexModule(ledger)], path);

    expect(ledger.calls).toEqual(['flaky:9007199254740993', 'flaky:9007199254740993']);
    expect(receipts(second, 'flaky')).toEqual([
      expect.objectContaining({
        subscription: handler.subscription,
        executionId: triggeredExecutionId(deleted('flaky'), handler)
      })
    ]);
    await second.close();
    apps.splice(apps.indexOf(second), 1);

    const third = await open([indexModule(ledger)], path);

    await third.get(OutboxDispatcher).dispatch();
    expect(ledger.calls).toHaveLength(2);
  });

  test('a batch of undecodable events stops only its own handler', async () => {
    const ledger = new Ledger();
    const app = await open(
      [indexModule(ledger)],
      undefined,
      { batchSize: 2 },
      new CorruptBatchLogger(ledger)
    );
    const events = app.get(OutboxRepository);
    const corrupt = [deleted('a-corrupt'), deleted('c-corrupt')];
    const valid = deleted('b-valid');

    app.get(DatabaseService).transaction([], (tx) => {
      for (const event of corrupt) events.append(tx, event, '{}', 0);

      events.append(tx, valid, JSON.stringify(encodeEvent(valid)), 0);
    });
    emit(app, { ...deleted('moved'), type: 'SourceProjectChanged' });

    await app.get(OutboxDispatcher).dispatch();

    expect(ledger.calls).toEqual(['b-valid:9007199254740993', 'moved']);
    expect(receipts(app, valid.eventId)).toHaveLength(1);
    expect(receipts(app, 'moved')).toHaveLength(1);

    for (const event of corrupt) expect(receipts(app, event.eventId)).toEqual([]);

    expect(storedEvents(app)).toEqual(
      expect.arrayContaining(corrupt.map((event) => ({ id: event.eventId })))
    );
    expect(app.get(SchedulerRegistry).getTimeouts()).toEqual([]);
  });

  test.each(['eventId', 'inputVersion'] as const)(
    'a stored event with a mismatched %s stays pending without delivery',
    async (field) => {
      const ledger = new Ledger();
      const app = await open([indexModule(ledger)], undefined, { batchSize: 1 });
      const events = app.get(OutboxRepository);
      const database = app.get(DatabaseService);
      const stored = deleted('stored');
      const payload = field === 'eventId' ? deleted('other') : { ...stored, inputVersion: 2 };

      ledger.onForget = () => {
        if (ledger.calls.length === 2) throw new Error('The handler reread the same stored event');
      };

      database.transaction([], (tx) => {
        // The alternate ID must exist so the old dispatcher can write its mismatched receipt.
        events.append(tx, { ...deleted('other'), depth: 8 }, '{}', 0);
        events.append(tx, stored, JSON.stringify(encodeEvent(payload)), 0);
      });
      await app.get(OutboxDispatcher).dispatch();

      expect(ledger.calls).toEqual([]);
      expect(receipts(app, stored.eventId)).toEqual([]);
      expect(receipts(app, 'other')).toEqual([]);
      expect(database.read((tx) => events.pending(tx, stored.type, handler, 8, 1))).toEqual([
        expect.objectContaining({ eventId: stored.eventId })
      ]);
    }
  );

  test('scheduled retries recover a failed handler and preserve event order', async () => {
    const ledger = new Ledger();
    const retried = Promise.withResolvers<void>();
    const delivered = Promise.withResolvers<void>();
    const app = await open([indexModule(ledger)], undefined, { retryDelay: 25 });
    const dispatcher = app.get(OutboxDispatcher);
    const scheduler = app.get(SchedulerRegistry);

    ledger.onForget = (eventId) => {
      if (ledger.calls.length === 2) retried.resolve();

      if (eventId === 'second') delivered.resolve();
    };
    ledger.failing = true;
    emit(app, deleted('first'));
    emit(app, deleted('second'));
    await dispatcher.dispatch();
    expect(scheduler.getTimeouts()).toHaveLength(1);
    expect(ledger.calls).toEqual(['first:9007199254740993']);

    await retried.promise;
    expect(receipts(app, 'first')).toEqual([]);
    expect(receipts(app, 'second')).toEqual([]);
    ledger.failing = false;

    await delivered.promise;
    await dispatcher.dispatch();
    expect(ledger.calls).toEqual([
      'first:9007199254740993',
      'first:9007199254740993',
      'first:9007199254740993',
      'second:9007199254740993'
    ]);
    expect(receipts(app, 'first')).toHaveLength(1);
    expect(receipts(app, 'second')).toHaveLength(1);
    expect(scheduler.getTimeouts()).toEqual([]);
  });

  test('a workflow and an aliased handler on the same event each receive it once', async () => {
    const ledger = new Ledger();
    const app = await open([CleanupModule, indexModule(ledger)]);

    emit(app, deleted('shared'));
    await app.get(OutboxDispatcher).dispatch();
    await app.get(OutboxDispatcher).dispatch();

    await expect(
      app.get(WorkflowControlService).result(triggeredExecutionId(deleted('shared'), trigger))
    ).resolves.toBe('forgot 9007199254740993');
    expect(ledger.calls).toEqual(['shared:9007199254740993']);
    expect(
      receipts(app, 'shared')
        .map((row) => row.subscription)
        .sort()
    ).toEqual([trigger.subscription, handler.subscription]);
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
