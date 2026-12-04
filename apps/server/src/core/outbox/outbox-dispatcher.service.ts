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

