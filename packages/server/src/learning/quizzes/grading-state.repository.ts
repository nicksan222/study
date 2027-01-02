import { and, eq, sql } from 'drizzle-orm';

import { errorKindSchema } from '#api/errors';
import { executionEventCorrelationId, executionOrder } from '#core/database';
import type { Transaction } from '#core/database';
import { executionStatus } from '#core/workflows';
import { workflow_instances } from '#schema';
import { configurationWaitReasonSchema } from '#workflows/api';

import type { GradingState } from '../entities/quiz-attempt.entity.ts';

/**
 * Why the grade for a submission is not coming on its own: the configuration its run waits for,
 * or the kind of failure that ended it. A run that is still working reports neither.
 */
export async function gradingState(tx: Transaction, eventId: string): Promise<GradingState> {
  const run = await tx
    .select({
      status: workflow_instances.status,
      cancelRequested: workflow_instances.cancel_requested,
      customStatus: workflow_instances.custom_status,
      failureName: sql<string | null>`json_extract(${workflow_instances.error}, '$.name')`
    })
    .from(workflow_instances)
    .where(
      and(
        eq(executionEventCorrelationId(workflow_instances.input), eventId),
        eq(workflow_instances.workflow, 'learning.quiz-grading')
      )
    )
    .orderBy(...executionOrder)
    .limit(1)
    .get();

  if (!run) return {};

  const status = executionStatus(run.status, Number(run.cancelRequested) === 1);

  if (status === 'suspended' && run.customStatus !== null) {
    const reason = configurationWaitReasonSchema.safeParse(JSON.parse(run.customStatus)).data;

    return reason ? { configurationWaitReason: reason } : {};
  }

  if (run.status === 'cancelled') return { failureKind: 'cancelled' };

  return run.status === 'failed' || run.status === 'compensation_failed'
    ? { failureKind: errorKindSchema.safeParse(run.failureName).data ?? 'internal' }
    : {};
}
