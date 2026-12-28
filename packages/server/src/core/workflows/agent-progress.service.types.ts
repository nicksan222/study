import type { AgentObservation, ProcedurePurpose } from '#workflows/api';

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

/** What an agent run started inside a traced step needs to belong to it. */
export interface StepRun {
  readonly signal: AbortSignal;
  readonly attempt: number;
  readonly purpose: ProcedurePurpose;
  readonly observe: (observation: AgentObservation) => Promise<void>;
}
