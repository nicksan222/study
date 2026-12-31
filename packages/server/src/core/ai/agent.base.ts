import type { Type } from '@nestjs/common';
import type { FilePart, TextPart } from 'ai';
import type { z } from 'zod';

import type { AgentRuleKey, Language, ModelTier } from '#settings/api';

import type { AgentSkill } from './agent-skill.ts';

/**
 * One part of a user message, in the `ai` SDK's content-part shapes. An image is a file part with
 * an `image/*` media type.
 */
export type AgentPart = TextPart | FilePart;

/** The user message of a run: text, or text with the files and images it reads. */
export type AgentPrompt = string | readonly AgentPart[];

/**
 * A typed model task. Subclasses are injectable providers of the feature that owns the task and
 * declare everything a run needs: the model tier, the instructions, the input and output schemas,
 * the user rules that may refine it, the skills it applies and the tool classes it may call.
 *
 * An agent without `output` answers in text; one with `output` answers with a validated object.
 * `prompt` returns text, or message parts when the model must read a file or an image.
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
  /** Shared know-how appended to the instructions, in order. */
  readonly skills: readonly AgentSkill[] = [];
  /** Tool providers with `@AgentFunction()` methods, or `WebSearchTool`. */
  readonly tools: readonly Type[] = [];

  abstract instructions(language: Language): string;
  abstract prompt(input: Input): AgentPrompt;
}

export type AgentInput<A> = A extends Agent<infer I, unknown> ? I : never;

export type AgentOutput<A> = A extends Agent<unknown, infer O> ? O : never;

/** Any agent, whatever its input and output. */
export type AgentBase = Agent<unknown, unknown>;
