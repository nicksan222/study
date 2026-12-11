import { AgentFunction } from '@nestjs/ai';
import { applyDecorators } from '@nestjs/common';

import { modelInput } from './model-input.ts';
import { ToolGuide } from './tool-guide.decorator.ts';
import type { ToolGuideOptions } from './tool-guide.decorator.ts';

/** Registers a Nest AI tool with Study's model-safe inputs and assistant capability guide. */
export function AssistantTool<Input>(options: ToolGuideOptions<Input>): MethodDecorator {
  const { name, description } = options;
  const inputSchema = modelInput(options.inputSchema);

  return applyDecorators(
    AgentFunction({ name, description, inputSchema }),
    ToolGuide({ ...options, inputSchema, assistant: true })
  );
}
