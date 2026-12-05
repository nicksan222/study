import type { WorkflowStatus } from '@nestjs/workflows';

import type { Execution } from '../../workflows/entities/execution.entity.ts';

const statuses = {
  pending: 'queued',
  running: 'running',
  compensating: 'running',
  suspended: 'suspended',
  cancelled: 'cancelled',
  completed: 'completed',
  failed: 'completed',
  compensation_failed: 'completed'
} as const satisfies Record<WorkflowStatus, Execution['status']>;

export function executionStatus(
  status: WorkflowStatus,
  cancelRequested: boolean
): Execution['status'] {
  const value = statuses[status];

  return cancelRequested && (value === 'running' || value === 'suspended' || value === 'queued')
    ? 'cancelling'
    : value;
}
