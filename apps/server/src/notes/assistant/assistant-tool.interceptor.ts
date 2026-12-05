import { AiExecutionContext } from '@nestjs/ai';
import type { AiContextType } from '@nestjs/ai';
import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { JsonValue } from '@study/contracts';
import { from, lastValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';

import { ToolGuide } from '../../core/ai/tools/tool-guide.decorator.ts';
import * as featureErrors from '../errors.ts';
import { AssistantRuns } from './assistant-runs.service.ts';
import type { AssistantToolContext } from './assistant-runs.types.ts';
import { NoteAssistantService } from './note-assistant.service.ts';
import { modelJson, sortedJson } from './support/assistant-json.ts';

/**
 * Runs a changing tool call at most once per question. The call is recorded before execution.
 * A retry or reanswer receives the recorded result as JSON.
 */
@Injectable()
export class AssistantToolInterceptor implements NestInterceptor {
  constructor(
    private readonly runs: AssistantRuns,
    private readonly assistant: NoteAssistantService,
    private readonly reflector: Reflector
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType<AiContextType>() !== 'ai') return next.handle();

    const guide = this.reflector.get(ToolGuide, context.getHandler());

    if (!guide?.assistant) return next.handle();

    const call = AiExecutionContext.create(context);
    const tool = call.getContext<NonNullable<AssistantToolContext['request']>>();
    const run = async () => modelJson(await lastValueFrom(next.handle()));

    return from(guide.mutates ? this.durable(tool, modelJson(call.getInput()), run) : run());
  }

  private async durable(
    tool: AssistantToolContext,
    input: JsonValue,
    run: () => Promise<JsonValue>
  ): Promise<JsonValue> {
    const key = this.runs.receipt(tool, tool.name);

    if (key === null) return run();

    const intent = this.assistant.retainAssistantTool({ ...key, input });

    if (sortedJson(intent.input) !== sortedJson(input))
      throw featureErrors.invalidInput(
        'This tool intent changed during retry. Inspect the previous result before requesting a new action.'
      );

    if (intent.result !== undefined) return intent.result;

    return this.assistant.completeAssistantTool({ ...key, result: await run() });
  }
}
