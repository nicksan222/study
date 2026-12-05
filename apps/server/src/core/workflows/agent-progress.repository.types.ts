import type { AgentObservation, ExecutionStatus } from '@study/contracts';

import type { workflow_agent_runs } from '../database/index.ts';

export type AgentUpdate = Exclude<AgentObservation['event'], { type: 'start' }>;

export type AgentRunRow = typeof workflow_agent_runs.$inferSelect;

/** One stored run with its workflow run's public status and summed model usage. */
export interface AgentRunRecord {
  readonly run: AgentRunRow;
  readonly executionStatus: ExecutionStatus;
  readonly usage: { readonly input: number; readonly output: number; readonly requests: number };
}
