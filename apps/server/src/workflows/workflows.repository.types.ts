import type { workflow_instances } from '../core/database/index.ts';

type InstanceRow = typeof workflow_instances.$inferSelect;

export type ExecutionRow = Pick<InstanceRow, 'id' | 'workflow' | 'status'> & {
  cancelRequested: number;
  customStatus: string | null;
  failureName: string | null;
  correlationId: string | null;
  createdAt: number;
  updatedAt: number;
};
