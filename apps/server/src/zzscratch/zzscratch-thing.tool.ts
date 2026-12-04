import { Injectable } from '@nestjs/common';
import type { AgentFunctionContext } from '@nestjs/ai';
import { z } from 'zod';

import type { AgentEnvironment } from '../core/ai/agent-environment.ts';
import { AgentTool } from '../core/ai/tools/agent-tool.ts';

const inputSchema = z.object({ query: z.string().min(1) });

/** Listed in an agent's `tools`; each `@AgentTool()` method is one tool the model may call. */
@Injectable()
export class ZzscratchThingTool {
  @AgentTool({
    name: 'zzscratch_thing',
    description: 'What the tool returns, in one sentence the model reads.',
    inputSchema,
    mutates: false,
    when: 'When the model should call it.',
    examples: ['A request that should use it.'],
    limits: 'What it cannot do.'
  })
  async run(
    { query }: z.infer<typeof inputSchema>,
    context: AgentFunctionContext<AgentEnvironment>
  ): Promise<string> {
    context.signal.throwIfAborted();

    return query;
  }
}
