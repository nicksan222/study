import type { AgentObservation, ProcedurePurpose } from '../../workflows/dto/agent-progress.dto.ts';

/** The step invocation an agent reports for; one run id belongs to one owner. */
export interface AgentRunOwner {
  readonly instanceId: string;
  readonly step: string;
  readonly attempt: number;
}

export type ProcedureObservation<T> = {
  readonly runId: AgentObservation['runId'];
  readonly parentRunId?: AgentObservation['runId'];
  readonly purpose: ProcedurePurpose;
  readonly inputSummary?: unknown;
  readonly outputSummary?: (value: T) => unknown;
};
