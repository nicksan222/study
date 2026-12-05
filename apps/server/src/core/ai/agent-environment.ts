import type { z } from 'zod';

import type { sourcesOutputSchema } from '../../api/ai/sources.ts';
import type { AgentToolSequence } from './tools/agent-tool-sequence.ts';

export type SourceEvidence = z.infer<typeof sourcesOutputSchema>;

/** What a run offers its tools, as `context.request` of `AgentFunctionContext`. */
export interface AgentEnvironment {
  readonly runId: string;
  /** Agents above this run: 0 for a run nobody else started. */
  readonly depth: number;
  /** The tool call of the parent run that started this run. */
  readonly toolCallId?: string;
  /** Preserves the order of the tools this run requested. */
  readonly tools: AgentToolSequence;
  /** Searches the passages captured for this run. */
  readonly searchSources?: (
    query: string,
    signal: AbortSignal
  ) => SourceEvidence | Promise<SourceEvidence>;
}
