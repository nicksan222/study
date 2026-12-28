import { AiExecutionContext } from '@nestjs/ai';
import type { AiContextType } from '@nestjs/ai';
import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { from, lastValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';

import type { JsonValue } from '#api/json';
import { ToolGuide } from '#core/ai';

import type { AssistantToolReceipt } from '../entities/assistant.entity.ts';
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

    return from(
      guide.mutates
        ? this.durable(tool, modelJson(call.getInput()), run, guide.retryMayDiffer)
        : run()
    );
  }

  private async durable(
    tool: AssistantToolContext,
    input: JsonValue,
    run: () => Promise<JsonValue>,
    retryMayDiffer = false
  ): Promise<JsonValue> {
    const key = this.runs.receipt(tool, tool.name);

    if (key === null) return run();

    const intent = await this.assistant.retainAssistantTool({ ...key, input });

    if (sortedJson(intent.input) !== sortedJson(input)) {
      if (retryMayDiffer) return alreadyRan(intent);

      throw featureErrors.invalidInput(
        'This tool intent changed during retry. Inspect the previous result before requesting a new action.'
      );
    }

    if (intent.result !== undefined) return intent.result;

    return this.assistant.completeAssistantTool({ ...key, result: await run() });
  }
}

/** Tells the model what an earlier attempt at the same answer ran, in place of its new call. */
function alreadyRan({ input, result }: AssistantToolReceipt): JsonValue {
  return {
    status: 'skipped',
    reason:
      result === undefined
        ? 'An earlier attempt at this answer was interrupted while running "earlier". It may have saved some changes. Check the current state, then call again for what is still missing.'
        : 'An earlier attempt at this answer already ran "earlier" and its changes are saved. Use its result, or call again for what is still missing.',
    earlier: { input, result: result ?? null }
  };
}
