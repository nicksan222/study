import type { ModelTier } from '@study/contracts';
import type { LanguageModel } from 'ai';
import type { z } from 'zod';

/** What is being invoked: an agent, or a tool by its name and input schema. */
export interface InvocationTarget {
  readonly id?: string;
  readonly input: z.ZodType;
  readonly output?: z.ZodType;
}

export interface AgentInvocation {
  readonly definition: InvocationTarget;
  readonly input: unknown;
}

/**
 * The seam every model call and tool call passes through. The application uses the tier models
 * and runs tools directly; a test replaces it to script answers and hold tool calls.
 */
export interface AgentInvocations {
  /** The model for one agent call, or undefined for the tier's configured model. */
  model(tier: ModelTier, call: AgentInvocation): Promise<LanguageModel | undefined>;
  executeTool(
    call: AgentInvocation,
    run: () => Promise<unknown>,
    signal?: AbortSignal
  ): Promise<unknown>;
}

export const AGENT_INVOCATIONS = Symbol('AGENT_INVOCATIONS');

export const directInvocations: AgentInvocations = {
  model: () => Promise.resolve(undefined),
  executeTool: (_call, run) => run()
};
