import { Injectable } from '@nestjs/common';

import type { WorkflowEvent, WorkflowEventType } from '../../api/events.ts';
import type { Transaction } from '../database/database.service.ts';
import {
  and,
  asc,
  eq,
  lt,
  notExists,
  sql,
  workflowEvents,
  workflowReceipts,
  workflow_instances,
  workflow_retired_correlations
} from '../database/index.ts';
import type { Delivery, StoredEvent } from './outbox.types.ts';

export type { Delivery, StoredEvent } from './outbox.types.ts';

/** Outbox events and their delivery receipts. */
@Injectable()
export class OutboxRepository {
  isRetired(tx: Transaction, correlationId: string, type: WorkflowEventType): boolean {
    return (
      tx.orm
        .select({ id: workflow_retired_correlations.correlation_id })
        .from(workflow_retired_correlations)
        .where(
          and(
            eq(workflow_retired_correlations.correlation_id, correlationId),
            eq(workflow_retired_correlations.event_type, type)
          )
        )
        .get() !== undefined
    );
  }

  append(tx: Transaction, event: WorkflowEvent, payload: string, createdAt: number): void {
    tx.orm
      .insert(workflowEvents)
      .values({
        eventId: event.eventId,
        type: event.type,
        causationId: event.causationId,
        correlationId: event.correlationId,
        inputVersion: event.inputVersion,
        depth: event.depth,
        payload,
        createdAt
      })
      .run();
  }

  /**
   * Events of `type` below `maxDepth`, in commit order, that have no receipt for `delivery` and
   * whose correlation has not retired the type.
   */
  pending(
    tx: Transaction,
    type: WorkflowEventType,
    delivery: Delivery,
    maxDepth: number,
    limit: number
  ): StoredEvent[] {
    const retiredCorrelation = tx.orm
      .select({ correlationId: workflow_retired_correlations.correlation_id })
      .from(workflow_retired_correlations)
      .where(
        and(
          eq(workflow_retired_correlations.correlation_id, workflowEvents.correlationId),
          eq(workflow_retired_correlations.event_type, workflowEvents.type)
        )
      );
    const receipt = tx.orm
      .select({ eventId: workflowReceipts.eventId })
      .from(workflowReceipts)
      .where(
        and(
          eq(workflowReceipts.eventId, workflowEvents.eventId),
          eq(workflowReceipts.subscription, delivery.subscription),
          eq(workflowReceipts.workflowVersion, delivery.version),
          eq(workflowReceipts.inputVersion, workflowEvents.inputVersion)
        )
      );

    return tx.orm
      .select({
        eventId: workflowEvents.eventId,
        inputVersion: sql<number>`${workflowEvents.inputVersion}`.mapWith(Number),
        payload: workflowEvents.payload
      })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, type),
          lt(workflowEvents.depth, maxDepth),
          notExists(retiredCorrelation),
          notExists(receipt)
        )
      )
      .orderBy(asc(workflowEvents.createdAt), asc(workflowEvents.eventId))
      .limit(limit)
      .all();
  }

  receipt(
    tx: Transaction,
    event: WorkflowEvent,
    delivery: Delivery,
    executionId: string,
    createdAt: number
  ): void {
    tx.orm
      .insert(workflowReceipts)
      .values({
        eventId: event.eventId,
        subscription: delivery.subscription,
        workflowVersion: delivery.version,
        inputVersion: event.inputVersion,
        executionId,
        createdAt
      })
      .onConflictDoNothing()
      .run();
  }

  hasInstance(tx: Transaction, id: string): boolean {
    return (
      tx.orm
        .select({ id: workflow_instances.id })
        .from(workflow_instances)
        .where(eq(workflow_instances.id, id))
        .get() !== undefined
    );
  }
}
