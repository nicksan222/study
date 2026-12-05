/** @file Binds material persistence helpers to one transaction and its timestamps. */

import type { WorkflowEvent } from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

/** Second-resolution timestamp source. */
export interface TimestampSource {
  unixSeconds(): bigint;
}

/** Transaction-bound resources shared by every material persistence helper. */
export type StoreResources = {
  readonly db: Pick<Transaction, 'orm'>;
  /** Operational time for eligibility and completion. */
  readonly clock: TimestampSource;
  /** Persisted presentation timestamps. */
  readonly timestampClock: TimestampSource;
  /** Restores an event from a stored event row's payload. */
  readonly decodeEvent: (payload: string) => WorkflowEvent;
};

export function unixSeconds(clock: TimestampSource): bigint {
  return clock.unixSeconds();
}

/** Flattens a store's queries and mutations into one transaction-bound object. */
export function bindStore<Q, M>(
  make: (resources: StoreResources) => { queries: Q; mutations: M }
): (resources: StoreResources) => Q & M {
  return (resources) => {
    const store = make(resources);

    return { ...store.queries, ...store.mutations };
  };
}
