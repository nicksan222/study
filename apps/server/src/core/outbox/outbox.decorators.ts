import type { Type } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import type { WorkflowEvent, WorkflowEventType } from '../../api/events.ts';

export { eventOf } from './event-codec.ts';
export type { OutboxInput } from './event-codec.ts';

/** The decoded event of one type, as `@OnOutboxEvent` handlers receive it. */
export type OutboxEventOf<T extends WorkflowEventType> = Extract<WorkflowEvent, { type: T }>;

interface SubscriptionOptions {
  /** Stable receipt identity: lowercase words separated by `/` or `-`, unique across the app. */
  readonly subscription: string;
  /** Raise it to deliver every retained event of this type again under the new definition. */
  readonly version?: number;
  /** Event types the subscriber may emit; the dispatcher rejects cycles and unbounded fanout. */
  readonly emits?: readonly WorkflowEventType[];
}

export interface StartsOnOptions<T> extends SubscriptionOptions {
  /** Synchronous policy read on every dispatch; events wait undelivered while it returns false. */
  readonly enabled?: (workflow: T) => boolean;
}

export type OnOutboxEventOptions = SubscriptionOptions;

export interface Subscription {
  readonly event: WorkflowEventType;
  readonly subscription: string;
  readonly version: number;
  readonly emits: readonly WorkflowEventType[];
  readonly enabled?: (instance: unknown) => boolean;
}

export const startsOnDecorator = DiscoveryService.createDecorator<Subscription>();

export const onOutboxEventDecorator = DiscoveryService.createDecorator<Subscription>();

function subscription(event: WorkflowEventType, options: SubscriptionOptions): Subscription {
  return {
    event,
    subscription: options.subscription,
    version: options.version ?? 1,
    emits: options.emits ?? []
  };
}

/**
 * Starts the decorated `@Workflow()` once per committed outbox event of `event`. The workflow's
 * input is `{ event }` in its stored form; read it with `eventOf(input)`.
 */
export function StartsOn<T>(
  event: WorkflowEventType,
  options: StartsOnOptions<T>
): (target: Type<T>) => void {
  return startsOnDecorator({
    ...subscription(event, options),
    ...(options.enabled ? { enabled: options.enabled as (instance: unknown) => boolean } : {})
  });
}

/**
 * Calls the decorated provider method after each committed outbox event of `event`, at least
 * once: a handler that throws, or whose process stops before it returns, receives the event
 * again on a later dispatch. The signal aborts when the application shuts down.
 */
export function OnOutboxEvent<T extends WorkflowEventType>(
  event: T,
  options: OnOutboxEventOptions
): <M extends (event: OutboxEventOf<T>, signal: AbortSignal) => unknown>(
  target: object,
  key: string | symbol,
  descriptor: TypedPropertyDescriptor<M>
) => void {
  return onOutboxEventDecorator(subscription(event, options));
}
