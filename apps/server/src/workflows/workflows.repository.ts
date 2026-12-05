import { Injectable } from '@nestjs/common';
import {
  StudyError,
  configurationWaitReasonSchema,
  errorKindSchema,
  executionIdSchema,
  executionSchema
} from '@study/contracts';
import type { ExecutionId, Execution, ExecutionsInput } from '@study/contracts';
import { and, desc, eq, inArray, sql, workflow_instances } from '@study/db';

import type { Transaction } from '../core/database/database.service.ts';

type InstanceRow = typeof workflow_instances.$inferSelect;

const correlationOf = sql<
  string | null
>`json_extract(${workflow_instances.input}, '$.event.correlationId')`;

const eventOf = sql<string | null>`json_extract(${workflow_instances.input}, '$.event.eventId')`;

/** A run that failed on a `StudyError` stores its kind as the error name. */
const failureNameOf = sql<string | null>`json_extract(${workflow_instances.error}, '$.name')`;

/**
 * Run ids carry no time and timestamps repeat within a millisecond (or under a fixed clock), so
 * SQLite's insertion rowid breaks ties: newer admissions list first.
 */
const admission = sql`${workflow_instances}.rowid`;

const columns = {
  id: workflow_instances.id,
  workflow: workflow_instances.workflow,
  status: workflow_instances.status,
  cancelRequested: workflow_instances.cancel_requested,
  customStatus: workflow_instances.custom_status,
  failureName: failureNameOf,
  correlationId: correlationOf,
  createdAt: workflow_instances.created_at,
  updatedAt: workflow_instances.updated_at
};

type ExecutionRow = Pick<InstanceRow, 'id' | 'workflow' | 'status'> & {
  cancelRequested: number;
  customStatus: string | null;
  failureName: string | null;
  correlationId: string | null;
  createdAt: number;
  updatedAt: number;
};

function statusOf({ status, cancelRequested }: ExecutionRow): Execution['status'] {
  const cancelling = Number(cancelRequested) === 1;

  switch (status) {
    case 'pending':
    case 'running':
    case 'compensating':
      return cancelling ? 'cancelling' : 'running';
    case 'suspended':
      return cancelling ? 'cancelling' : 'suspended';
    case 'cancelled':
      return 'cancelled';
    case 'completed':
    case 'failed':
    case 'compensation_failed':
      return 'completed';
  }
}

function outcomeOf({
  status,
  failureName
}: ExecutionRow): Pick<Execution, 'outcome' | 'failureKind'> {
  switch (status) {
    case 'completed':
      return { outcome: 'success', failureKind: null };
    case 'cancelled':
      return { outcome: 'failure', failureKind: 'cancelled' };
    case 'failed':
    case 'compensation_failed':
      return {
        outcome: 'failure',
        failureKind: errorKindSchema.safeParse(failureName).data ?? 'internal'
      };
    default:
      return { outcome: null, failureKind: null };
  }
}

/** A suspended run reports the configuration it waits for as its custom status. */
function configurationWaitOf(row: ExecutionRow, status: Execution['status']) {
  if (status !== 'suspended' || row.customStatus === null) return null;

  return configurationWaitReasonSchema.safeParse(JSON.parse(row.customStatus)).data ?? null;
}

function execution(row: ExecutionRow): Execution {
  const status = statusOf(row);

  return executionSchema.parse({
    id: row.id,
    workflow: row.workflow,
    correlationId: row.correlationId,
    status,
    ...outcomeOf(row),
    configurationWaitReason: configurationWaitOf(row, status),
    canCancel: status === 'running' || status === 'suspended',
    createdAtMs: BigInt(row.createdAt),
    updatedAtMs: BigInt(row.updatedAt)
  });
}

/** Workflow runs read as public executions; every method runs inside the caller's transaction. */
@Injectable()
export class WorkflowsRepository {
  execution(tx: Transaction, id: ExecutionId): Execution {
    const row = tx.orm
      .select(columns)
      .from(workflow_instances)
      .where(eq(workflow_instances.id, executionIdSchema.parse(id)))
      .get();

    if (!row) throw new StudyError('not_found', 'Workflow execution missing');

    return execution(row);
  }

  /** Newest first, filtered before the limit applies. */
  executions(tx: Transaction, input: ExecutionsInput): Execution[] {
    const { workflows, correlationId, eventId, before, limit } = input;

    return tx.orm
      .select(columns)
      .from(workflow_instances)
      .where(
        and(
          workflows === undefined ? undefined : inArray(workflow_instances.workflow, workflows),
          correlationId === undefined ? undefined : eq(correlationOf, correlationId),
          eventId === undefined ? undefined : eq(eventOf, eventId),
          before === undefined
            ? undefined
            : sql`(${workflow_instances.created_at}, ${admission}) < (${before.createdAtMs}, (SELECT cursor.rowid FROM ${workflow_instances} cursor WHERE cursor.${sql.identifier(workflow_instances.id.name)} = ${before.id}))`
        )
      )
      .orderBy(desc(workflow_instances.created_at), desc(admission))
      .limit(limit)
      .all()
      .map(execution);
  }
}
