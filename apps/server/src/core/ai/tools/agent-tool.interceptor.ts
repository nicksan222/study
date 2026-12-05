import type { AgentFunctionContext } from '@nestjs/ai';
import { Inject, Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { from, lastValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';
import type { z } from 'zod';

import type { AgentEnvironment } from '../agent-environment.ts';
import { AGENT_INVOCATIONS } from '../agent-invocations.tokens.ts';
import type { AgentInvocations } from '../agent-invocations.tokens.ts';
import type { AgentToolSequence } from './agent-tool-sequence.ts';

export const TOOL_INPUT = Symbol('TOOL_INPUT');

/** Passes every `@AgentTool()` call through `AGENT_INVOCATIONS`. */
@Injectable()
export class AgentToolInterceptor implements NestInterceptor {
  constructor(@Inject(AGENT_INVOCATIONS) private readonly invocations: AgentInvocations) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const [input, tool] = context.getArgs<[unknown, AgentFunctionContext<AgentEnvironment>]>();
    const schema = Reflect.getMetadata(TOOL_INPUT, context.getHandler()) as z.ZodType;

    const execute = () =>
      this.invocations.executeTool(
        { definition: { id: tool.name, input: schema }, input },
        () => lastValueFrom(next.handle()),
        tool.signal
      );

    const sequence: AgentToolSequence | undefined = tool.request?.tools;

    return from(sequence ? sequence.run(tool.toolCallId, execute, tool.signal) : execute());
  }
}
