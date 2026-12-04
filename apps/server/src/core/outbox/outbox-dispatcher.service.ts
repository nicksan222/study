import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy, Type } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { WorkflowClient } from '@nestjs/workflows';
import type { WorkflowEventType } from '@study/contracts';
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
import { STARTS_ON_METADATA } from './starts-on.decorator.ts';
import type { StartsOnTrigger } from './starts-on.decorator.ts';

const batchSize = 100;

const maxDepth = 8;

const maxFanout = 16;

interface Trigger extends StartsOnTrigger {
  readonly workflow: Type<unknown>;
  readonly instance: unknown;
}

/** Instance id shared by the dispatcher and any caller that wants to await the triggered run. */
export function triggeredExecutionId(
  event: { readonly eventId: string; readonly inputVersion: number },
  trigger: { readonly subscription: string; readonly workflowVersion: number }
): string {
  return new CryptoHasher('sha256')
    .update(
      JSON.stringify([
        event.eventId,
        trigger.subscription,
        trigger.workflowVersion,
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
 * Delivers committed outbox events to the workflows declared with `@StartsOn`. Each delivery
 * creates the workflow instance and its receipt in one transaction, so an event is started
 * exactly once per subscription and input version. Runs after every committed change and once
 * at startup, which picks up events whose delivery was missed.
 */
@Injectable()
export class OutboxDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcher.name);
  private triggers: readonly Trigger[] = [];
  private unsubscribe: (() => void) | undefined;
  private running: Promise<void> | undefined;
  private again = false;
  private scheduled = false;
  private closed = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly feed: ChangeFeedService,
    private readonly client: WorkflowClient,
    private readonly discovery: DiscoveryService,
    private readonly clock: Clock
  ) {}

  onApplicationBootstrap(): Promise<void> {
    this.triggers = this.discover();
    this.unsubscribe = this.feed.subscribe(() => this.schedule());

    return this.dispatch();
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    this.unsubscribe?.();
    await this.running;
  }

  /** Delivers every pending event; concurrent calls share one pass and request another. */
  dispatch(): Promise<void> {
    if (this.closed) return Promise.resolve();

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
    if (this.scheduled || this.closed) return;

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

      while (full && !this.closed) {
        const started: Promise<unknown>[] = [];

        full = this.database.transaction(['workflows'], (tx) =>
          this.triggers.some((trigger) => this.deliver(tx, trigger, started))
        );

        for (const result of await Promise.allSettled(started))
          if (result.status === 'rejected')
            this.logger.error('Starting a triggered workflow failed', result.reason);
      }
    } while (this.again && !this.closed);
  }

  /**
   * Starts the trigger's workflow for one batch of pending events. Returns whether a full batch
   * was delivered, meaning more may be waiting; an event that cannot start stays pending.
   */
  private deliver(tx: Transaction, trigger: Trigger, started: Promise<unknown>[]): boolean {
    if (trigger.enabled) {
      const enabled: unknown = trigger.enabled(trigger.instance);

      if (typeof enabled !== 'boolean')
        throw new TypeError(`Policy of subscription ${trigger.subscription} must return a boolean`);

      if (!enabled) return false;
    }

    const rows = tx.orm
      .select()
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, trigger.event),
          lt(workflowEvents.depth, maxDepth),
          sql`NOT EXISTS (SELECT 1 FROM workflow_retired_correlations r WHERE r.correlation_id = ${workflowEvents.correlationId} AND r.event_type = ${workflowEvents.type})`,
          sql`NOT EXISTS (SELECT 1 FROM ${workflowReceipts} WHERE ${workflowReceipts.eventId} = ${workflowEvents.eventId} AND ${workflowReceipts.subscription} = ${trigger.subscription} AND ${workflowReceipts.workflowVersion} = ${trigger.workflowVersion} AND ${workflowReceipts.inputVersion} = ${workflowEvents.inputVersion})`
        )
      )
      .orderBy(asc(workflowEvents.createdAt), asc(workflowEvents.eventId))
      .limit(batchSize)
      .all();

    let delivered = 0;

    for (const row of rows) {
      let event;

      try {
        event = decodeEvent(JSON.parse(row.payload));
      } catch (error) {
        this.logger.error(`Outbox event ${row.eventId} cannot be decoded`, error);
        continue;
      }

      const id = triggeredExecutionId(event, trigger);
      const input: OutboxInput = { event: encodeEvent(event) };

      // The store writes through `tx` before `start` first awaits, so the instance commits
      // with its receipt; the returned promise settles after commit and reports failures.
      started.push(this.client.start(trigger.workflow, input, { id, transaction: tx }));

      if (!this.exists(tx, id)) continue;

      tx.orm
        .insert(workflowReceipts)
        .values({
          eventId: event.eventId,
          subscription: trigger.subscription,
          workflowVersion: trigger.workflowVersion,
          inputVersion: event.inputVersion,
          executionId: id,
          createdAt: this.clock.now()
        })
        .onConflictDoNothing()
        .run();
      delivered++;
    }

    return rows.length === batchSize && delivered === rows.length;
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

  private discover(): Trigger[] {
    const triggers: Trigger[] = [];
    const subscriptions = new Set<string>();

    for (const wrapper of this.discovery.getProviders()) {
      const metatype = wrapper.metatype as Type<unknown> | undefined;

      if (typeof metatype !== 'function' || !wrapper.instance) continue;

      for (const trigger of (Reflect.getOwnMetadata(STARTS_ON_METADATA, metatype) ??
        []) as StartsOnTrigger[]) {
        if (
          !/^[a-z][a-z0-9/-]*$/.test(trigger.subscription) ||
          !Number.isSafeInteger(trigger.workflowVersion) ||
          trigger.workflowVersion < 1 ||
          subscriptions.has(trigger.subscription)
        )
          throw new Error(`Invalid or duplicate subscription ${trigger.subscription}`);

        subscriptions.add(trigger.subscription);
        triggers.push({ ...trigger, workflow: metatype, instance: wrapper.instance });
      }
    }

    validateTriggerGraph(triggers);

    return triggers;
  }
}
