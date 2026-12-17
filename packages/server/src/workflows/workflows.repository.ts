import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';

import type { Transaction } from '#core/database/database.service';
import { executionEventCorrelationId, executionEventId } from '#core/database/execution-event-sql';
import { executionOrder, executionsBefore } from '#core/database/execution-pagination';
import { workflow_instances } from '#core/database/index';
import { executionStatus } from '#core/workflows/workflow-engine.module';

import { errorKindSchema } from '../api/errors.ts';
import type { ExecutionsInput } from './dto/execution-page.dto.ts';
import { configurationWaitReasonSchema } from './entities/configuration-wait.entity.ts';
import { executionIdSchema, executionSchema } from './entities/execution.entity.ts';
import type { ExecutionId, Execution } from './entities/execution.entity.ts';
import * as featureErrors from './errors.ts';
import type { ExecutionRow } from './workflows.repository.types.ts';

const correlationOf = executionEventCorrelationId(workflow_instances.input);

const eventOf = executionEventId(workflow_instances.input);

/** A run that failed on a `StudyError` stores its kind as the error name. */
const failureNameOf = sql<string | null>`json_extract(${workflow_instances.error}, '$.name')`;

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
  const status = executionStatus(row.status, Number(row.cancelRequested) === 1);

  return executionSchema.parse({
    id: row.id,
    workflow: row.workflow,
    correlationId: row.correlationId,
    status,
    ...outcomeOf(row),
    configurationWaitReason: configurationWaitOf(row, status),
    canCancel: status === 'queued' || status === 'running' || status === 'suspended',
    createdAtMs: BigInt(row.createdAt),
    updatedAtMs: BigInt(row.updatedAt)
  });
}

/** Workflow runs read as public executions; every method runs inside the caller's transaction. */
@Injectable()
export class WorkflowsRepository {
  async execution(tx: Transaction, id: ExecutionId): Promise<Execution> {
    const row = await tx
      .select(columns)
      .from(workflow_instances)
      .where(eq(workflow_instances.id, executionIdSchema.parse(id)))
      .get();

    if (!row) throw featureErrors.notFound();

    return execution(row);
  }

  /** Newest first, filtered before the limit applies. */
  async executions(tx: Transaction, input: ExecutionsInput): Promise<Execution[]> {
    const { workflows, correlationId, eventId, before, limit } = input;

    return (
      await tx
        .select(columns)
        .from(workflow_instances)
        .where(
          and(
            workflows === undefined ? undefined : inArray(workflow_instances.workflow, workflows),
            correlationId === undefined ? undefined : eq(correlationOf, correlationId),
            eventId === undefined ? undefined : eq(eventOf, eventId),
            executionsBefore(before)
          )
        )
        .orderBy(...executionOrder)
        .limit(limit)
        .all()
    ).map(execution);
  }
}
