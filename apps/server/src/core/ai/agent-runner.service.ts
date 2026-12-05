import { AiModelError, AiOutputError, AiService } from '@nestjs/ai';
import type { AiCallOptions, AiTextResult, AiUsageEvent } from '@nestjs/ai';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { OnApplicationBootstrap, Type } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { isWorkflowInterrupt } from '@nestjs/workflows';
import { isRetryable, StudyError } from '@study/contracts';
import { agentRunIdSchema } from '@study/contracts';
import type {
  AgentObservation,
  AgentPhase,
  AgentUpdate,
  ErrorKind,
  Language,
  ProcedurePurpose
} from '@study/contracts';
import { APICallError } from 'ai';
import type { UIMessageChunk } from 'ai';

import { Clock } from '../clock/clock.service.ts';
import { featureHttpFailure } from '../errors/classify-error.ts';
import { traceDetail } from '../observability/trace.ts';
import { UsageService } from '../observability/usage.service.ts';
import { AdmissionService } from './admission.service.ts';
import type { AiWorkload } from './admission.service.ts';
import type { AgentEnvironment } from './agent-environment.ts';
import { AGENT_INVOCATIONS } from './agent-invocations.tokens.ts';
import type { AgentInvocations } from './agent-invocations.tokens.ts';
import { Agent } from './agent.base.ts';
import type { AgentInput, AgentOutput, AgentPrompt } from './agent.base.ts';
import { AI_PREFERENCES, defaultPreferences } from './ai.tokens.ts';
import type { AiPreferences } from './ai.tokens.ts';
import { defaultChatGptModels } from './model-policy.ts';
import type { ChatGptCallOptions } from './providers/chatgpt/chatgpt-model.ts';
import { AgentToolSequence } from './tools/agent-tool-sequence.ts';
import { isProviderTool, toolCapabilities } from './tools/agent-tool.decorator.ts';
import type { ToolCapability } from './tools/agent-tool.decorator.ts';

/** A tool's own progress, as it reports it through `context.reportProgress()`. */
export interface ToolProgress {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly progress: number;
  readonly total?: number;
  readonly message?: string;
}

export interface AgentRunOptions {
  readonly signal?: AbortSignal;
  readonly language?: Language;
  /** Identifies the run in usage rows and in tool context; generated when absent. */
  readonly runId?: string;
  /** Model steps, each a model call and its tool calls: 1 to 20, default 5. */
  readonly maxSteps?: number;
  /** Retries of a retryable failure before anything was published: 0 to 5, default 0. */
  readonly maxRetries?: number;
  readonly workload?: AiWorkload;
  /** Text deltas and tool calls of a text agent, as they happen. */
  readonly onProgress?: (update: AgentUpdate) => void;
  readonly onToolProgress?: (progress: ToolProgress) => void;
  /** Backs `CapturedSourcesTool` for this run. */
  readonly searchSources?: AgentEnvironment['searchSources'];
  /**
   * Durable progress of the run, such as `AgentProgressService.observe` bound to its step. Text is
   * batched: the first delta at once, then every 100 ms or 4096 characters. A throw stops the run.
   */
  readonly observe?: (observation: AgentObservation) => void;
  readonly phase?: AgentPhase;
  readonly purpose?: ProcedurePurpose;
  /** The workflow step attempt the run belongs to, from 1. */
  readonly attempt?: number;
  /** Omit the input from the run's trace, as for private material. */
  readonly recordInput?: boolean;
  /** The environment of the tool call that starts this run from inside another run. */
  readonly parent?: AgentEnvironment;
}

/** Agents may start agents through their tools up to this depth. */
const agentNestingLimit = 16;

const preferencesHeading =
  'User preferences (apply where compatible with the task, required output format and source fidelity):';

const capabilitiesHeading =
  'Available capabilities (use this guide when explaining what you can do):';

/**
 * Runs agents against the configured model tiers: validates input, composes instructions, admits
 * the call, records usage per model call and maps every failure to a `StudyError`.
 */
@Injectable()
export class AgentRunner implements OnApplicationBootstrap {
  private readonly preferences: AiPreferences;
  private readonly agents = new Map<unknown, Agent<unknown, unknown>>();

  constructor(
    private readonly ai: AiService,
    private readonly admission: AdmissionService,
    private readonly usage: UsageService,
    private readonly discovery: DiscoveryService,
    private readonly clock: Clock,
    @Inject(AGENT_INVOCATIONS) private readonly invocations: AgentInvocations,
    @Optional() @Inject(AI_PREFERENCES) preferences?: AiPreferences
  ) {
    this.preferences = preferences ?? defaultPreferences;
  }

  /** Every `Agent` provider of the application, by class. */
  onApplicationBootstrap(): void {
    for (const { instance } of this.discovery.getProviders())
      if (instance instanceof Agent) this.agents.set(instance.constructor, instance);
  }

  /** The agent provider registered for `type`. */
  agent<A extends Agent<unknown, unknown>>(type: Type<A>): A {
    const agent = this.agents.get(type);

    if (!agent) throw new StudyError('internal', `Agent ${type.name} is not a provider`);

    return agent as A;
  }

  async run<A extends Agent<unknown, unknown>>(
    type: Type<A>,
    input: AgentInput<A>,
    options: AgentRunOptions = {}
  ): Promise<AgentOutput<A>> {
    return this.runAgent(this.agent(type), input, options) as Promise<AgentOutput<A>>;
  }

  /** Runs an agent instance with a prompt already prepared, as context preparation does. */
  async runAgent(
    agent: Agent<unknown, unknown>,
    input: unknown,
    options: AgentRunOptions & { readonly prompt?: string } = {}
  ): Promise<unknown> {
    const { steps, retries } = agentLimits(options);
    const depth = options.parent ? options.parent.depth + 1 : 0;

    if (depth >= agentNestingLimit)
      throw new StudyError('invalid_input', 'Agent nesting limit exceeded');

    const parsed = agent.input.safeParse(input);

    if (!parsed.success)
      throw new StudyError('invalid_input', 'Invalid agent input', { cause: parsed.error });

    const prompt = validatedPrompt(agent, parsed.data, options.prompt);
    const runId = agentRunIdSchema.parse(options.runId ?? crypto.randomUUID());
    const stop = new AbortController();
    const signal = options.signal ? AbortSignal.any([options.signal, stop.signal]) : stop.signal;
    const progress = agentProgress(agent, parsed.data, options, runId, this.clock.now(), stop);
    const tools = new AgentToolSequence(this.clock);
    const environment: AgentEnvironment = {
      runId,
      depth,
      searchSources: options.searchSources,
      tools
    };
    let published = false;
    const publish = (update: AgentUpdate) => {
      published = true;
      progress.write(update);
      options.onProgress?.(update);
    };

    try {
      progress.write({ type: 'start' });

      const call = await this.callOptions(
        agent,
        parsed.data,
        prompt,
        steps,
        environment,
        signal,
        options.language
      );

      const output = await attempts(
        () =>
          this.admission.run(
            () =>
              agent.output
                ? this.generateObject(agent, call)
                : this.streamText(call, publish, tools, options.onToolProgress),
            { workload: options.workload, signal }
          ),
        retries,
        (error) => progress.failure ?? agentFailure(error, signal),
        (failure) => !published && isRetryable(failure.kind) && failure.resource !== 'ai_capacity'
      );

      if (tools.failure) throw tools.failure;

      progress.write({ type: 'complete', output: traceDetail(output) });
      progress.close();

      return output;
    } catch (error) {
      if (isWorkflowInterrupt(signal.reason)) {
        progress.close();

        throw signal.reason;
      }

      const failure = progress.failure ?? agentFailure(error, signal);

      progress.fail(failure.kind);

      throw failure;
    }
  }

  private async callOptions(
    agent: Agent<unknown, unknown>,
    input: unknown,
    prompt: AgentPrompt,
    maxSteps: number,
    environment: AgentEnvironment,
    signal: AbortSignal,
    preferredLanguage?: Language
  ): Promise<AiCallOptions> {
    const [language, model, override] = await Promise.all([
      preferredLanguage ?? this.preferences.language(),
      this.preferences.modelFor(agent.tier),
      this.invocations.model(agent.tier, { definition: agent, input, prompt })
    ]);
    const rules = await this.rules(agent);
    const capabilities = agent.tools.flatMap(toolCapabilities);
    const chatgpt: ChatGptCallOptions = {
      model: model ?? defaultChatGptModels[agent.tier],
      webSearch: agent.tools.some(isProviderTool)
    };

    return {
      model: override ?? agent.tier,
      label: agent.name,
      instructions: withCapabilities(withRules(agent.instructions(language), rules), capabilities),
      ...(typeof prompt === 'string'
        ? { prompt }
        : { messages: [{ role: 'user' as const, content: [...prompt] }] }),
      tools: agent.tools.filter((tool) => !isProviderTool(tool)),
      caller: { request: environment },
      maxSteps,
      fallback: false,
      abortSignal: signal,
      providerOptions: { chatgpt: { ...chatgpt } },
      onUsage: (event) => this.recordUsage(environment.runId, agent.name, chatgpt, event)
    };
  }

  private async rules(agent: Agent<unknown, unknown>): Promise<string[]> {
    const keys = [...new Set(agent.rules)];
    const values = await Promise.all(keys.map((key) => this.preferences.agentRule(key)));

    return values.map((value) => value.trim()).filter(Boolean);
  }

  private recordUsage(
    runId: string,
    agent: string,
    chatgpt: ChatGptCallOptions,
    event: AiUsageEvent
  ): void {
    const provider = event.model.provider;

    this.usage.record({
      runId,
      agent,
      provider,
      model: provider === 'chatgpt' && chatgpt.model ? chatgpt.model : event.model.modelId,
      usage: {
        inputTokens: event.usage.inputTokens,
        outputTokens: event.usage.outputTokens,
        cachedInputTokens: event.usage.cachedInputTokens,
        reasoningTokens: event.usage.reasoningTokens
      }
    });
  }

  private async generateObject(
    agent: Agent<unknown, unknown>,
    call: AiCallOptions
  ): Promise<unknown> {
    if (!agent.output) throw new StudyError('internal', 'Agent output schema is missing');

    const result = await this.ai.generateObject({
      ...call,
      schema: agent.output,
      schemaName: 'response'
    });

    completed(result);

    return result.object;
  }

  private async streamText(
    call: AiCallOptions,
    publish: (update: AgentUpdate) => void,
    tools: AgentToolSequence,
    onToolProgress?: (progress: ToolProgress) => void
  ): Promise<string> {
    const stream = this.ai.streamText(call);
    const names = new Map<string, string>();
    const reader = stream.toUIMessageStream({ errorText: () => '' }).getReader();

    try {
      for (;;) {
        const { done, value } = await reader.read();

        if (done) break;

        const update = agentUpdate(value, names, tools);

        if (update) publish(update);

        if (value.type === 'tool-output-error') {
          const failure =
            tools.read(value.toolCallId)?.failure ??
            new StudyError('internal', 'Agent tool failed');

          stream.abort(failure);

          throw failure;
        }

        if (value.type === 'data-tool-progress' && onToolProgress)
          onToolProgress(value.data as ToolProgress);
      }
    } finally {
      reader.releaseLock();
    }

    const result = await stream.result;

    completed(result);

    if (!result.text.trim()) throw new StudyError('transient', 'Agent output was empty');

    return result.text;
  }
}

function agentLimits(options: AgentRunOptions): { steps: number; retries: number } {
  const steps = options.maxSteps ?? 5;
  const retries = options.maxRetries ?? 0;

  if (
    !Number.isInteger(steps) ||
    steps < 1 ||
    steps > 20 ||
    !Number.isInteger(retries) ||
    retries < 0 ||
    retries > 5
  )
    throw new StudyError('invalid_input', 'Invalid agent limits');

  return { steps, retries };
}

function withRules(instructions: string, rules: readonly string[]): string {
  return rules.length === 0
    ? instructions
    : `${instructions}\n\n${preferencesHeading}\n${rules.join('\n\n')}`;
}

function withCapabilities(instructions: string, capabilities: readonly ToolCapability[]): string {
  if (capabilities.length === 0) return instructions;

  const wiki = capabilities.map(
    ({ name, mutates, description, when, examples, limits }) =>
      `${name} (${mutates ? 'changes local data' : 'read only'}): ${description}\nWhen: ${when}\nExamples: ${examples.join(' | ')}\nLimits: ${limits}`
  );

  return `${instructions}\n\n${capabilitiesHeading}\n${wiki.join('\n\n')}`;
}

function completed(result: AiTextResult): void {
  if (result.finishReason === 'tool-calls')
    throw new StudyError('transient', 'Agent step limit reached');

  if (result.finishReason !== 'stop')
    throw new StudyError('transient', 'Agent response did not complete');
}

function agentUpdate(
  chunk: UIMessageChunk,
  names: Map<string, string>,
  tools: AgentToolSequence
): AgentUpdate | undefined {
  switch (chunk.type) {
    case 'text-delta':
      return chunk.delta ? { type: 'text-delta', text: chunk.delta } : undefined;

    case 'tool-input-available':
      names.set(chunk.toolCallId, chunk.toolName);

      return {
        type: 'tool-start',
        toolCallId: chunk.toolCallId,
        toolName: chunk.toolName,
        input: traceDetail(chunk.input)
      };

    case 'tool-output-available':
    case 'tool-output-error':
      return finishedTool(chunk, names.get(chunk.toolCallId), tools.read(chunk.toolCallId));

    default:
      return undefined;
  }
}

function finishedTool(
  chunk: Extract<UIMessageChunk, { type: 'tool-output-available' | 'tool-output-error' }>,
  name: string | undefined,
  execution: ReturnType<AgentToolSequence['read']>
): AgentUpdate {
  const base = {
    type: 'tool-finish' as const,
    toolCallId: chunk.toolCallId,
    toolName: name ?? '',
    startedAtMs: execution?.startedAtMs,
    finishedAtMs: execution?.finishedAtMs
  };

  if (chunk.type === 'tool-output-available')
    return { ...base, outcome: 'success', output: traceDetail(chunk.output) };

  const errorKind = execution?.failure?.kind ?? 'internal';

  return { ...base, outcome: errorKind === 'cancelled' ? 'cancelled' : 'failure', errorKind };
}

function validatedPrompt(
  agent: Agent<unknown, unknown>,
  input: unknown,
  prepared: string | undefined
): AgentPrompt {
  try {
    return prepared ?? agent.prompt(input);
  } catch (cause) {
    throw new StudyError('invalid_input', 'Invalid agent prompt', { cause });
  }
}

function agentProgress(
  agent: Agent<unknown, unknown>,
  input: unknown,
  options: AgentRunOptions,
  runId: ReturnType<typeof agentRunIdSchema.parse>,
  now: number,
  stop: AbortController
): ProgressBatch {
  return new ProgressBatch(
    {
      runId,
      agentId: agent.id,
      phase: options.phase ?? 'generating',
      mode: agent.output ? 'object' : 'text',
      trace: {
        kind: 'agent',
        purpose: options.purpose ?? 'agent',
        parentRunId: options.parent ? agentRunIdSchema.parse(options.parent.runId) : null,
        ...(options.parent?.toolCallId ? { parentToolCallId: options.parent.toolCallId } : {}),
        attempt: options.attempt ?? 1,
        startedAtMs: BigInt(now),
        ...(options.recordInput === false ? {} : { input: traceDetail(input) })
      }
    },
    options.observe,
    (error) => stop.abort(error)
  );
}

const httpFailureKinds: Partial<Record<number, ErrorKind>> = {
  400: 'invalid_input',
  401: 'auth',
  402: 'config',
  403: 'auth',
  404: 'model_unavailable',
  405: 'unsupported',
  408: 'transient',
  409: 'transient',
  422: 'invalid_input',
  429: 'rate_limited'
};

function httpFailure(status: number): ErrorKind {
  return httpFailureKinds[status] ?? (status >= 500 ? 'transient' : 'config');
}

function studyCause(error: unknown, depth = 0): StudyError | undefined {
  if (depth > 8 || !error || typeof error !== 'object') return undefined;

  if (error instanceof StudyError) return error;

  const declared = featureHttpFailure(error);

  if (declared) {
    const { failure } = declared;

    return new StudyError(failure.kind, failure.message, { ...failure, cause: error });
  }

  if (error instanceof AiModelError) {
    for (const { error: attempt } of error.attempts.toReversed()) {
      const found = studyCause(attempt, depth + 1);

      if (found) return found;
    }
  }

  return 'cause' in error ? studyCause(error.cause, depth + 1) : undefined;
}

function apiCause(error: unknown, depth = 0): APICallError | undefined {
  if (depth > 8 || !error || typeof error !== 'object') return undefined;

  if (APICallError.isInstance(error)) return error;

  if (error instanceof AiModelError) {
    for (const { error: attempt } of error.attempts.toReversed()) {
      const found = apiCause(attempt, depth + 1);

      if (found) return found;
    }
  }

  return 'cause' in error ? apiCause(error.cause, depth + 1) : undefined;
}

/** The `StudyError` a failed run reports. */
/** Runs `work` again after a failure `retryable` accepts, at most `retries` more times. */
async function attempts<T>(
  work: () => Promise<T>,
  retries: number,
  failed: (error: unknown) => StudyError,
  retryable: (failure: StudyError) => boolean
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      const failure = failed(error);

      if (attempt >= retries || !retryable(failure)) throw failure;
    }
  }
}

function agentFailure(error: unknown, signal?: AbortSignal): StudyError {
  if (signal?.aborted)
    return error instanceof StudyError && error.kind === 'cancelled'
      ? error
      : new StudyError('cancelled', 'Agent request cancelled', { cause: error });

  const study = studyCause(error);

  if (study) return study;

  if (error instanceof AiOutputError)
    return error.cause === undefined
      ? new StudyError('transient', 'Agent response did not complete', { cause: error })
      : new StudyError('transient', 'Agent output did not match its schema', { cause: error });

  const api = apiCause(error);

  if (api?.statusCode !== undefined)
    return new StudyError(httpFailure(api.statusCode), 'Model request failed', { cause: error });

  return new StudyError('transient', 'Agent request failed', { cause: error });
}

type ObservedEvent = AgentObservation['event'];

/** Durable progress of one run: text is coalesced, every other event flushes it first. */
class ProgressBatch {
  failure?: StudyError;
  private pending = '';
  private first = true;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly run: Omit<AgentObservation, 'event'>,
    private readonly observe: ((observation: AgentObservation) => void) | undefined,
    private readonly abort: (error: StudyError) => void
  ) {
    if (observe) {
      this.timer = setInterval(() => this.flush(), 100);
      this.timer.unref?.();
    }
  }

  write(event: ObservedEvent): void {
    if (!this.observe || this.failure) return;

    if (event.type === 'text-delta') {
      this.pending += event.text;

      // Show the first text immediately and bound buffering between timed flushes.
      if (this.first || this.pending.length >= 4096) this.flush();

      return;
    }

    this.flush();
    this.emit(event);
  }

  fail(kind: ErrorKind): void {
    if (this.observe && !this.failure) {
      this.flush();

      try {
        this.observe({ ...this.run, event: { type: 'failed', kind } });
      } catch {
        // The run already failed; its owner may reject the final progress update.
      }
    }

    this.close();
  }

  close(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private flush(): void {
    if (!this.pending) return;

    const text = this.pending;

    this.pending = '';
    this.first = false;
    this.emit({ type: 'text-delta', text });
  }

  private emit(event: ObservedEvent): void {
    if (this.failure) return;

    try {
      this.observe?.({ ...this.run, event });
    } catch (error) {
      this.failure =
        error instanceof StudyError
          ? error
          : new StudyError('internal', 'Agent progress failed', { cause: error });
      this.close();
      this.abort(this.failure);
    }
  }
}
