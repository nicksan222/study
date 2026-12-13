import type { Language } from '../../settings/entities/app-settings.entity.ts';
import type {
  AgentObservation,
  AgentUpdate,
  ProcedurePurpose
} from '../../workflows/dto/agent-progress.dto.ts';
import type { AgentPhase } from '../../workflows/entities/agent-phase.entity.ts';
import type { AiWorkload } from './admission.service.types.ts';
import type { AgentEnvironment } from './agent-environment.ts';

/** A tool's own progress, as it reports it through `context.reportProgress()`. */
export interface ToolProgress {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly progress: number;
  readonly total?: number;
  readonly message?: string;
}

export interface AgentRunOptions {
  readonly signal?: AbortSignal;
  readonly language?: Language;
  /** Identifies the run in usage rows and in tool context; generated when absent. */
  readonly runId?: string;
  /** Model steps, each a model call and its tool calls: 1 to 20, default 5. */
  readonly maxSteps?: number;
  /** Retries of a retryable failure before anything was published: 0 to 5, default 0. */
  readonly maxRetries?: number;
  readonly workload?: AiWorkload;
  /** Text deltas and tool calls of a text agent, as they happen. */
  readonly onProgress?: (update: AgentUpdate) => void;
  readonly onToolProgress?: (progress: ToolProgress) => void;
  /** Backs `CapturedSourcesTool` for this run. */
  readonly searchSources?: AgentEnvironment['searchSources'];
  /**
   * Durable progress of the run, such as `AgentProgressService.observe` bound to its step. Text is
   * batched: the first delta at once, then every 100 ms or 4096 characters. A failed write stops
   * the run.
   */
  readonly observe?: (observation: AgentObservation) => void | Promise<void>;
  readonly phase?: AgentPhase;
  readonly purpose?: ProcedurePurpose;
  /** The workflow step attempt the run belongs to, from 1. */
  readonly attempt?: number;
  /** Omit the input from the run's trace, as for private material. */
  readonly recordInput?: boolean;
  /** The environment of the tool call that starts this run from inside another run. */
  readonly parent?: AgentEnvironment;
}

export type ObservedEvent = AgentObservation['event'];
