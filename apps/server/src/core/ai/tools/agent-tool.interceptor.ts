import { AiExecutionContext } from '@nestjs/ai';
import type { AiContextType } from '@nestjs/ai';
import { Inject, Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, lastValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';

import type { AgentEnvironment } from '../agent-environment.ts';
import { AGENT_INVOCATIONS } from '../agent-invocations.tokens.ts';
import type { AgentInvocations } from '../agent-invocations.tokens.ts';
import type { AgentToolSequence } from './agent-tool-sequence.ts';
import { agentToolOptions } from './agent-tool.decorator.ts';

/** Serializes model tool calls for a Study run and exposes declared tools to its test seam. */
@Injectable()
export class AgentToolInterceptor implements NestInterceptor {
  constructor(
    @Inject(AGENT_INVOCATIONS) private readonly invocations: AgentInvocations,
    private readonly reflector: Reflector
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType<AiContextType>() !== 'ai') return next.handle();

    const call = AiExecutionContext.create(context);
    const tool = call.getContext<AgentEnvironment>();
    const definition = this.reflector.get(agentToolOptions, context.getHandler());
    const invoke = () => lastValueFrom(next.handle());
    const execute = definition
      ? () =>
          this.invocations.executeTool(
            {
              definition: { id: tool.name, input: definition.inputSchema },
              input: call.getInput()
            },
            invoke,
            tool.signal
          )
      : invoke;

    const sequence: AgentToolSequence | undefined = tool.request?.tools;

    return from(sequence ? sequence.run(tool.toolCallId, execute, tool.signal) : execute());
  }
}
