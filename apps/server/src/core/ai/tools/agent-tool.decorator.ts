import { AgentFunction } from '@nestjs/ai';
import { applyDecorators } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { z } from 'zod';

/** What the model is told about a tool when it explains what it can do. */
export interface ToolCapability {
  readonly name: string;
  readonly description: string;
  /** The tool changes local data. */
  readonly mutates: boolean;
  readonly when: string;
  readonly examples: readonly string[];
  readonly limits: string;
}

export interface AgentToolOptions<Input> extends Omit<ToolCapability, 'name'> {
  /** 1 to 64 characters out of `A-Z a-z 0-9 _ -`. */
  readonly name: string;
  readonly inputSchema: z.ZodType<Input>;
}

export const agentToolOptions = Reflector.createDecorator<AgentToolOptions<unknown>>();

/** Marks an injectable capability executed by the model provider. */
export const ProviderTool = Reflector.createDecorator<ToolCapability & { name: 'web_search' }>();

/**
 * Makes a provider method a model tool, called as `(input, context: AgentFunctionContext)`.
 * The application also keeps the capability guide and the schema used by its invocation fixtures.
 */
export function AgentTool<Input>(options: AgentToolOptions<Input>): MethodDecorator {
  return applyDecorators(
    AgentFunction({
      name: options.name,
      description: options.description,
      inputSchema: options.inputSchema
    }),
    agentToolOptions(options)
  );
}
