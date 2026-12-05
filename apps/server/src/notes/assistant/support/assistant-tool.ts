import { AiExecutionContext } from '@nestjs/ai';
import type { AgentFunctionContext, AiContextType } from '@nestjs/ai';
import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { JsonValue, NoteId, VersionId } from '@study/contracts';
import { from, lastValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';

import { ToolGuide } from '../../../core/ai/tools/tool-guide.decorator.ts';
import * as featureErrors from '../../errors.ts';
import { NoteAssistantService } from '../note-assistant.service.ts';
import { modelJson, sortedJson } from './assistant-json.ts';

/** What a tool call of an Assistant reply receives about its run. */
export type AssistantToolContext = AgentFunctionContext<{ readonly runId: string }>;

/** The chat a reply runs for: the notebook its tools may reach and the question they act on. */
export interface AssistantScope {
  /** The notebook a scoped chat belongs to, or the chat itself. */
  readonly noteId: NoteId;
  /** The question being answered; a reanswer shares its tool receipts. */
  readonly versionId: VersionId | undefined;
}

interface AssistantRun extends AssistantScope {
  readonly ordinals: Map<string, number>;
}

/** Assistant replies in progress, by the run id their tools receive. */
@Injectable()
export class AssistantRuns {
  private readonly runs = new Map<string, AssistantRun>();

  /** Registers `scope` for `runId` until the returned function is called. */
  open(runId: string, scope: AssistantScope): () => void {
    this.runs.set(runId, { ...scope, ordinals: new Map() });

    return () => this.runs.delete(runId);
  }

  /** The notebook the tools of a scoped reply may reach. */
  scope(context: AssistantToolContext): NoteId {
    const run = this.run(context);

    if (!run) throw featureErrors.unsupported('Notebook tools need a notebook Assistant reply');

    return run.noteId;
  }

  /** The receipt key of the next call of `name`, when the run answers a recorded question. */
  receipt(
    context: AssistantToolContext,
    name: string
  ): { readonly versionId: VersionId; readonly name: string; readonly ordinal: number } | null {
    const run = this.run(context);

    if (!run || run.versionId === undefined) return null;

    const ordinal = (run.ordinals.get(name) ?? 0) + 1;

    run.ordinals.set(name, ordinal);

    return { versionId: run.versionId, name, ordinal };
  }

  private run(context: AssistantToolContext | undefined) {
    const runId = context?.request?.runId;

    return runId === undefined ? undefined : this.runs.get(runId);
  }
}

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
