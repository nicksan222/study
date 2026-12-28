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

export interface ToolGuideOptions<Input> extends Omit<ToolCapability, 'name'> {
  /** 1 to 64 characters out of `A-Z a-z 0-9 _ -`. */
  readonly name: string;
  readonly inputSchema: z.ZodType<Input>;
  /**
   * The input is written anew on each attempt, as code is. A retry with other input tells the model
   * what already ran instead of failing the reply.
   */
  readonly retryMayDiffer?: boolean;
}

/** Adds Study's capability guide and fixture schema to a Nest agent function. */
export const ToolGuide = Reflector.createDecorator<
  ToolGuideOptions<unknown> & { readonly assistant?: true }
>();

/** Marks an injectable capability executed by the model provider. */
export const ProviderTool = Reflector.createDecorator<ToolCapability & { name: 'web_search' }>();
