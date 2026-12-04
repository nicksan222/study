import type { z } from 'zod';
import type { sourcesOutputSchema } from '@study/contracts';

export type SourceEvidence = z.infer<typeof sourcesOutputSchema>;

/** What a run offers its tools, as `context.request` of `AgentFunctionContext`. */
export interface AgentEnvironment {
  readonly runId: string;
  /** Searches the passages captured for this run. */
  readonly searchSources?: (
    query: string,
    signal: AbortSignal
  ) => SourceEvidence | Promise<SourceEvidence>;
}
