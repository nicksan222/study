import type { Type } from '@nestjs/common';
import type { WorkflowEventType } from '@study/contracts';

export const STARTS_ON_METADATA = 'study:outbox:starts-on';

export interface StartsOnOptions<T> {
  /** Stable receipt identity: lowercase words separated by `/` or `-`, unique across the app. */
  readonly subscription: string;
  /** Raise it to dispatch every retained event of this type again under the new definition. */
  readonly workflowVersion?: number;
  /** Event types this workflow may emit; the dispatcher rejects cycles and unbounded fanout. */
  readonly emits?: readonly WorkflowEventType[];
  /** Synchronous policy read on every dispatch; events wait undelivered while it returns false. */
  readonly enabled?: (workflow: T) => boolean;
}

export interface StartsOnTrigger extends Required<Omit<StartsOnOptions<unknown>, 'enabled'>> {
  readonly event: WorkflowEventType;
  readonly enabled?: (workflow: unknown) => boolean;
}

/**
 * Starts the decorated `@Workflow` once per committed outbox event of `event`. The workflow's
 * input is `{ event }` in its stored form; read it with `eventOf(input)`.
 */
export function StartsOn<T>(event: WorkflowEventType, options: StartsOnOptions<T>) {
  return (target: Type<T>): void => {
    const triggers: StartsOnTrigger[] = Reflect.getOwnMetadata(STARTS_ON_METADATA, target) ?? [];
    const trigger: StartsOnTrigger = {
      event,
      subscription: options.subscription,
      workflowVersion: options.workflowVersion ?? 1,
      emits: options.emits ?? [],
      ...(options.enabled ? { enabled: options.enabled as (workflow: unknown) => boolean } : {})
    };

    Reflect.defineMetadata(STARTS_ON_METADATA, [...triggers, trigger], target);
  };
}
