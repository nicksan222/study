import type { Type } from '@nestjs/common';
import type { AgentRuleKey, Language, ModelTier } from '@study/contracts';
import type { z } from 'zod';

/**
 * A typed model task. Subclasses are injectable providers of the feature that owns the task and
 * declare everything a run needs: the model tier, the instructions, the input and output schemas,
 * the user rules that may refine it and the tool classes it may call.
 *
 * An agent without `output` answers in text; one with `output` answers with a validated object.
 */
export abstract class Agent<Input = unknown, Output = string> {
  /** Stable name recorded with usage and progress. */
  abstract readonly name: string;

  /** The name the invocation seam matches calls by. */
  get id(): string {
    return this.name;
  }

  abstract readonly tier: ModelTier;
  abstract readonly input: z.ZodType<Input>;
  readonly output?: z.ZodType<Output>;
  /** User rules appended to the instructions, in order. */
  readonly rules: readonly AgentRuleKey[] = [];
  /** Tool classes: providers with `@AgentTool()` methods, or `WebSearchTool`. */
  readonly tools: readonly Type[] = [];

  abstract instructions(language: Language): string;
  abstract prompt(input: Input): string;
}

export type AgentInput<A> = A extends Agent<infer I, unknown> ? I : never;

export type AgentOutput<A> = A extends Agent<unknown, infer O> ? O : never;

/** Any agent, whatever its input and output. */
export type AgentBase = Agent<unknown, unknown>;

