import type { AgentFunctionContext } from '@nestjs/ai';
import { applyDecorators, Injectable, SetMetadata, UseInterceptors } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type { JsonValue, NoteId, VersionId } from '@study/contracts';
import { from, lastValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';

import type { AgentEnvironment } from '../../core/ai/agent-environment.ts';
import { AgentTool } from '../../core/ai/tools/agent-tool.decorator.ts';
import type { AgentToolOptions } from '../../core/ai/tools/agent-tool.decorator.ts';
import { NoteAssistantService } from '../note-assistant.service.ts';
import { modelInput, modelJson, sortedJson } from './assistant-json.ts';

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
  scope(context: AgentFunctionContext<AgentEnvironment>): NoteId {
    const run = this.run(context);

    if (!run) throw new StudyError('unsupported', 'Notebook tools need a notebook Assistant reply');

    return run.noteId;
  }

  /** The receipt key of the next call of `name`, when the run answers a recorded question. */
  receipt(
    context: AgentFunctionContext<AgentEnvironment>,
    name: string
  ): { readonly versionId: VersionId; readonly name: string; readonly ordinal: number } | null {
    const run = this.run(context);

    if (!run || run.versionId === undefined) return null;

    const ordinal = (run.ordinals.get(name) ?? 0) + 1;

    run.ordinals.set(name, ordinal);

    return { versionId: run.versionId, name, ordinal };
  }

  private run(context: AgentFunctionContext<AgentEnvironment> | undefined) {
    const runId = context?.request?.runId;

    return runId === undefined ? undefined : this.runs.get(runId);
  }
}

const MUTATES = Symbol('ASSISTANT_TOOL_MUTATES');

/**
 * Keeps a changing tool call to one effect per question: the call is recorded before it runs, and
 * a retry or reanswer receives the recorded result. Results reach the model as JSON.
 */
@Injectable()
export class AssistantToolInterceptor implements NestInterceptor {
  constructor(
    private readonly runs: AssistantRuns,
    private readonly assistant: NoteAssistantService
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const [input, tool] = context.getArgs<[unknown, AgentFunctionContext<AgentEnvironment>]>();
    const mutates = Reflect.getMetadata(MUTATES, context.getHandler()) === true;
    const run = async () => modelJson(await lastValueFrom(next.handle()));

    return from(mutates ? this.durable(tool, modelJson(input), run) : run());
  }

  private async durable(
    tool: AgentFunctionContext<AgentEnvironment>,
    input: JsonValue,
    run: () => Promise<JsonValue>
  ): Promise<JsonValue> {
    const key = this.runs.receipt(tool, tool.name);

    if (key === null) return run();

    const intent = this.assistant.retainAssistantTool({ ...key, input });

    if (sortedJson(intent.input) !== sortedJson(input))
      throw new StudyError(
        'invalid_input',
        'This tool intent changed during retry. Inspect the previous result before requesting a new action.'
      );

    if (intent.result !== undefined) return intent.result;

    return this.assistant.completeAssistantTool({ ...key, result: await run() });
  }
}

/**
 * An `@AgentTool()` of the Assistant: identifiers are decimal strings for the model, and a
 * changing call is durable for the question it answers.
 */
export function AssistantTool<Input>(options: AgentToolOptions<Input>): MethodDecorator {
  return applyDecorators(
    AgentTool({ ...options, inputSchema: modelInput(options.inputSchema) }),
    SetMetadata(MUTATES, options.mutates),
    UseInterceptors(AssistantToolInterceptor)
  );
}
