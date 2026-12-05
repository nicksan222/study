import { AgentFunction } from '@nestjs/ai';
import { applyDecorators, SetMetadata, UseInterceptors } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import type { z } from 'zod';

import { AgentToolInterceptor, TOOL_INPUT } from './agent-tool.interceptor.ts';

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

const TOOL_CAPABILITY = Symbol('TOOL_CAPABILITY');

/**
 * Makes a provider method a model tool, called as `(input, context: AgentFunctionContext)`.
 * A tool failure is recorded with its public kind before the run ends.
 */
export function AgentTool<Input>(options: AgentToolOptions<Input>): MethodDecorator {
  const { inputSchema, ...capability } = options;

  return applyDecorators(
    AgentFunction({ name: options.name, description: options.description, inputSchema }),
    SetMetadata(TOOL_CAPABILITY, capability satisfies ToolCapability),
    SetMetadata(TOOL_INPUT, inputSchema),
    UseInterceptors(AgentToolInterceptor)
  );
}

/** Marks an injectable tool implemented by the model provider. */
export const ProviderTool = DiscoveryService.createDecorator<ToolCapability>();

export function isProviderTool(type: Type): boolean {
  return Reflect.hasMetadata(ProviderTool.KEY, type);
}

/** The capabilities declared by the `@AgentTool()` methods of a tool class, or by a provider tool. */
export function toolCapabilities(type: Type): readonly ToolCapability[] {
  const provider = Reflect.getMetadata(ProviderTool.KEY, type) as ToolCapability | undefined;

  if (provider) return [provider];

  const capabilities: ToolCapability[] = [];

  for (
    let prototype: object | null = type.prototype as object;
    prototype && prototype !== Object.prototype;
    prototype = Object.getPrototypeOf(prototype) as object | null
  ) {
    for (const key of Object.getOwnPropertyNames(prototype)) {
      const method = Object.getOwnPropertyDescriptor(prototype, key)?.value as unknown;

      if (typeof method !== 'function') continue;

      const capability = Reflect.getMetadata(TOOL_CAPABILITY, method) as ToolCapability | undefined;

      if (capability && !capabilities.some(({ name }) => name === capability.name))
        capabilities.push(capability);
    }
  }

  return capabilities;
}
