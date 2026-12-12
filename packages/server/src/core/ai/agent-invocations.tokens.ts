import type { LanguageModel } from 'ai';
import type { z } from 'zod';

import type { ModelTier } from '../../settings/entities/llm-settings.entity.ts';

/** What is being invoked: an agent, or a tool by its name and input schema. */
export interface InvocationTarget {
  readonly tier?: ModelTier;
  readonly id?: string;
  readonly input: z.ZodType;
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
  model(call: AgentInvocation): Promise<LanguageModel | undefined>;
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
