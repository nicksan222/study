import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy, Type } from '@nestjs/common';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { WorkflowClient } from '@nestjs/workflows';
import type { WorkflowEvent, WorkflowEventType } from '@study/contracts';
import {
  and,
  asc,
  eq,
  lt,
  sql,
  workflowEvents,
  workflowReceipts,
  workflow_instances
} from '@study/db';
import { CryptoHasher } from 'bun';

import { Clock } from '../clock/clock.service.ts';
import { ChangeFeedService } from '../database/change-feed.service.ts';
import { DatabaseService } from '../database/database.service.ts';
import type { Transaction } from '../database/database.service.ts';
import { decodeEvent, encodeEvent } from './event-codec.ts';
import type { OutboxInput } from './event-codec.ts';
import { onOutboxEventDecorator, startsOnDecorator } from './outbox.decorators.ts';
import type { Subscription } from './outbox.decorators.ts';
import { OUTBOX_OPTIONS } from './outbox.module-definition.ts';
import type { OutboxModuleOptions } from './outbox.module-definition.ts';

const maxDepth = 8;

const maxFanout = 16;

interface Trigger extends Subscription {
  readonly workflow: Type<unknown>;
  readonly instance: unknown;
}

interface Handler extends Subscription {
  readonly handle: (event: WorkflowEvent, signal: AbortSignal) => unknown;
}

/**
 * Delivery id of one event to one subscription: the instance id of a triggered workflow, which a
 * caller may await, and the receipt id of a handler delivery.
 */
export function triggeredExecutionId(
  event: { readonly eventId: string; readonly inputVersion: number },
  subscription: { readonly subscription: string; readonly version: number }
): string {
  return new CryptoHasher('sha256')
    .update(
      JSON.stringify([
        event.eventId,
        subscription.subscription,
        subscription.version,
        event.inputVersion
      ])
    )
    .digest('hex');
}

/** Rejects trigger graphs with cycles, chains deeper than the depth fence or excessive fanout. */
export function validateTriggerGraph(
  edges: readonly {
    readonly event: WorkflowEventType;
    readonly emits: readonly WorkflowEventType[];
  }[]
): void {
  const children = new Map<WorkflowEventType, WorkflowEventType[]>();

  for (const edge of edges)
    children.set(edge.event, [...(children.get(edge.event) ?? []), ...edge.emits]);

  const visit = (type: WorkflowEventType, path: readonly WorkflowEventType[]): number => {
    if (path.includes(type))
      throw new Error(`Workflow trigger cycle: ${[...path, type].join(' -> ')}`);

    if (path.length >= maxDepth) throw new Error('Workflow trigger chain is too deep');

    const count = (children.get(type) ?? []).reduce(
      (n, child) => n + 1 + visit(child, [...path, type]),
      0
    );

    if (count > maxFanout) throw new Error('Workflow trigger fanout is too large');

    return count;
  };

  for (const edge of edges) visit(edge.event, []);
}

/**
 * Delivers committed outbox events to `@StartsOn` workflows and `@OnOutboxEvent` handlers. A
 * workflow start commits its instance with the receipt, so each event starts one run per
 * subscription and version. A handler's receipt commits after it returns, so a handler that throws
 * or is interrupted receives the event again. Runs after every committed change and once at
 * startup, which picks up deliveries a stopped process missed.
 */
@Injectable()
export class OutboxDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcher.name);
  private readonly batchSize: number;
  private readonly retryDelay: number;
  private readonly abort = new AbortController();
  private readonly failures = new Map<string, { attempts: number; waiting: boolean }>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private triggers: readonly Trigger[] = [];
  private handlers: readonly Handler[] = [];
  private unsubscribe: (() => void) | undefined;
  private running: Promise<void> | undefined;
  private again = false;
  private scheduled = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly feed: ChangeFeedService,
    private readonly client: WorkflowClient,
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly clock: Clock,
    @Inject(OUTBOX_OPTIONS) options: OutboxModuleOptions
  ) {
    this.batchSize = options.batchSize ?? 100;
    this.retryDelay = options.retryDelay ?? 1000;
  }

  onApplicationBootstrap(): Promise<void> {
    this.discover();
    this.unsubscribe = this.feed.subscribe(() => this.schedule());

    return this.dispatch();
  }

  async onModuleDestroy(): Promise<void> {
    this.abort.abort(new Error('The application is shutting down'));
    this.unsubscribe?.();

    for (const timer of this.timers) clearTimeout(timer);

    this.timers.clear();
    await this.running;
  }

  /** Delivers every pending event; concurrent calls share one pass and request another. */
  dispatch(): Promise<void> {
    if (this.abort.signal.aborted) return Promise.resolve();

    if (this.running) {
      this.again = true;

      return this.running;
    }

    this.running = this.drain().finally(() => {
      this.running = undefined;
    });

    return this.running;
  }

  private schedule(): void {
    if (this.scheduled || this.abort.signal.aborted) return;

    this.scheduled = true;
    // The feed publishes from inside the committing call; deliver once it has returned.
    queueMicrotask(() => {
      this.scheduled = false;
      this.dispatch().catch((error: unknown) =>
        this.logger.error('Delivering outbox events failed', error)
      );
    });
  }

  private async drain(): Promise<void> {
    do {
      this.again = false;

      let full = true;

      while (full && !this.abort.signal.aborted) {
        const started: Promise<unknown>[] = [];

        full = this.database.transaction(['workflows'], (tx) =>
          this.triggers.some((trigger) => this.start(tx, trigger, started))
        );

        for (const result of await Promise.allSettled(started))
          if (result.status === 'rejected')
            this.logger.error('Starting a triggered workflow failed', result.reason);
      }

      for (const handler of this.handlers) await this.handle(handler);
    } while (this.again && !this.abort.signal.aborted);
  }

  private pending(tx: Transaction, subscription: Subscription, limit: number) {
    return tx.orm
      .select()
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, subscription.event),
          lt(workflowEvents.depth, maxDepth),
          sql`NOT EXISTS (SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id = ${workflowEvents.correlationId} AND r.event_type = ${workflowEvents.type})`,
          sql`NOT EXISTS (SELECT 1 FROM ${workflowReceipts} WHERE ${workflowReceipts.eventId} = ${workflowEvents.eventId} AND ${workflowReceipts.subscription} = ${subscription.subscription} AND ${workflowReceipts.workflowVersion} = ${subscription.version} AND ${workflowReceipts.inputVersion} = ${workflowEvents.inputVersion})`
        )
      )
      .orderBy(asc(workflowEvents.createdAt), asc(workflowEvents.eventId))
      .limit(limit)
      .all();
  }

  private decode(row: typeof workflowEvents.$inferSelect): WorkflowEvent | undefined {
    try {
      return decodeEvent(JSON.parse(row.payload));
    } catch (error) {
      this.logger.error(`Outbox event ${row.eventId} cannot be decoded`, error);

      return undefined;
    }
  }

  private receipt(tx: Transaction, event: WorkflowEvent, subscription: Subscription, id: string) {
    tx.orm
      .insert(workflowReceipts)
      .values({
        eventId: event.eventId,
        subscription: subscription.subscription,
        workflowVersion: subscription.version,
        inputVersion: event.inputVersion,
        executionId: id,
        createdAt: this.clock.now()
      })
      .onConflictDoNothing()
      .run();
  }

  /**
   * Starts the trigger's workflow for one batch of pending events. Returns whether a full batch
   * was delivered, meaning more may be waiting; an event that cannot start stays pending.
   */
  private start(tx: Transaction, trigger: Trigger, started: Promise<unknown>[]): boolean {
    if (trigger.enabled) {
      const enabled: unknown = trigger.enabled(trigger.instance);

      if (typeof enabled !== 'boolean')
        throw new TypeError(`Policy of subscription ${trigger.subscription} must return a boolean`);

      if (!enabled) return false;
    }

    const rows = this.pending(tx, trigger, this.batchSize);

    let delivered = 0;

    for (const row of rows) {
      const event = this.decode(row);

      if (!event) continue;

      const id = triggeredExecutionId(event, trigger);
      const input: OutboxInput = { event: encodeEvent(event) };

      // The store writes through `tx` before `start` first awaits, so the instance commits
      // with its receipt; the returned promise settles after commit and reports failures.
      started.push(this.client.start(trigger.workflow, input, { id, transaction: tx }));

      if (!this.exists(tx, id)) continue;

      this.receipt(tx, event, trigger, id);
      delivered++;
    }

    return rows.length === this.batchSize && delivered === rows.length;
  }

  /**
   * Calls the handler for each pending event in commit order, committing a receipt after each
   * success. A failure stops this subscription until its retry delay, which doubles per failure.
   */
  private async handle(handler: Handler): Promise<void> {
    const failure = this.failures.get(handler.subscription);

    if (failure?.waiting) return;

    for (;;) {
      const rows = this.database.read((tx) => this.pending(tx, handler, this.batchSize));

      for (const row of rows) {
        if (this.abort.signal.aborted) return;

        const event = this.decode(row);

        if (!event) continue;

        try {
          await handler.handle(event, this.abort.signal);
        } catch (error) {
          this.retryLater(handler, error);

          return;
        }

        const id = triggeredExecutionId(event, handler);

        this.database.transaction(['workflows'], (tx) => this.receipt(tx, event, handler, id));
        this.failures.delete(handler.subscription);
      }

      if (rows.length < this.batchSize) return;
    }
  }

  private retryLater(handler: Handler, error: unknown): void {
    if (this.abort.signal.aborted) return;

    const attempts = (this.failures.get(handler.subscription)?.attempts ?? 0) + 1;
    const delay = Math.min(this.retryDelay * 2 ** (attempts - 1), 60_000);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.failures.set(handler.subscription, { attempts, waiting: false });
      this.schedule();
    }, delay);

    this.logger.error(`Outbox handler ${handler.subscription} failed; retrying later`, error);
    this.failures.set(handler.subscription, { attempts, waiting: true });
    this.timers.add(timer);
  }

  private exists(tx: Transaction, id: string): boolean {
    return (
      tx.orm
        .select({ id: workflow_instances.id })
        .from(workflow_instances)
        .where(eq(workflow_instances.id, id))
        .get() !== undefined
    );
  }

  private discover(): void {
    const triggers: Trigger[] = [];
    const handlers: Handler[] = [];
    const subscriptions = new Set<string>();
    const claim = (subscription: Subscription) => {
      if (
        !/^[a-z][a-z0-9/-]*$/.test(subscription.subscription) ||
        !Number.isSafeInteger(subscription.version) ||
        subscription.version < 1 ||
        subscriptions.has(subscription.subscription)
      )
        throw new Error(`Invalid or duplicate subscription ${subscription.subscription}`);

      subscriptions.add(subscription.subscription);
    };

    for (const wrapper of this.discovery.getProviders()) {
      const instance: unknown = wrapper.instance;

      if (!instance || typeof instance !== 'object' || !wrapper.isDependencyTreeStatic()) continue;

      const trigger = this.discovery.getMetadataByDecorator(startsOnDecorator, wrapper);

      if (trigger && typeof wrapper.metatype === 'function') {
        claim(trigger);
        triggers.push({ ...trigger, workflow: wrapper.metatype as Type<unknown>, instance });
      }

      for (const method of this.scanner.getAllMethodNames(Object.getPrototypeOf(instance))) {
        const handler = this.discovery.getMetadataByDecorator(
          onOutboxEventDecorator,
          wrapper,
          method
        );

        if (!handler) continue;

        claim(handler);

        const handle = (instance as Record<string, (...args: unknown[]) => unknown>)[method];

        handlers.push({
          ...handler,
          handle: (event, signal) => handle.call(instance, event, signal)
        });
      }
    }

    validateTriggerGraph([...triggers, ...handlers]);
    this.triggers = triggers;
    this.handlers = handlers;
  }
}
