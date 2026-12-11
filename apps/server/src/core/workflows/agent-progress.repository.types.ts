import type { AgentObservation } from '../../workflows/dto/agent-progress.dto.ts';
import type { ExecutionStatus } from '../../workflows/entities/execution.entity.ts';
import type { workflow_agent_runs } from '../database/index.ts';

/** Progress or a terminal observation applied to an already-created run. */
export type AgentRunUpdate = Exclude<AgentObservation['event'], { type: 'start' }>;

export type AgentRunRow = typeof workflow_agent_runs.$inferSelect;

/** One stored run with its workflow run's public status and summed model usage. */
export interface AgentRunRecord {
  readonly run: AgentRunRow;
  readonly executionStatus: ExecutionStatus;
  readonly usage: { readonly input: number; readonly output: number; readonly requests: number };
}
