import { Inject, Injectable, Optional } from '@nestjs/common';
import type { OnApplicationBootstrap, Type } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { AiModelError, AiOutputError, AiService } from '@nestjs/ai';
import type { AiCallOptions, AiTextResult, AiUsageEvent } from '@nestjs/ai';
import { isRetryable, StudyError } from '@study/contracts';
import type { AgentUpdate, ErrorKind } from '@study/contracts';
import { APICallError } from 'ai';
import type { UIMessageChunk } from 'ai';

import { traceDetail } from '../observability/trace.ts';
import { UsageService } from '../observability/usage.service.ts';
import type { AgentEnvironment } from './agent-environment.ts';
import { AGENT_INVOCATIONS } from './agent-invocations.ts';
import type { AgentInvocations } from './agent-invocations.ts';
import { Agent } from './agent.base.ts';
import type { AgentInput, AgentOutput } from './agent.base.ts';
import { AI_PREFERENCES, defaultPreferences } from './ai.tokens.ts';
import type { AiPreferences } from './ai.tokens.ts';
import { AdmissionService } from './admission.service.ts';
import type { AiWorkload } from './admission.service.ts';
import { defaultChatGptModels } from './model-policy.ts';
import type { ChatGptCallOptions } from './providers/chatgpt/chatgpt-model.ts';
import { isProviderTool, toolCapabilities } from './tools/agent-tool.ts';
import type { ToolCapability } from './tools/agent-tool.ts';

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
}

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
    const parsed = agent.input.safeParse(input);

    if (!parsed.success)
      throw new StudyError('invalid_input', 'Invalid agent input', { cause: parsed.error });

    let prompt: string;

    try {
      prompt = options.prompt ?? agent.prompt(parsed.data);
    } catch (cause) {
      throw new StudyError('invalid_input', 'Invalid agent prompt', { cause });
    }

    const call = await this.callOptions(agent, parsed.data, prompt, steps, options);
    let published = false;
    const publish = (update: AgentUpdate) => {
      published = true;
      options.onProgress?.(update);
    };

    for (let attempt = 0; ; attempt++) {
      try {
        return await this.admission.run(
          () =>
            agent.output
              ? this.generateObject(agent, call)
              : this.streamText(call, publish, options.onToolProgress),
          { workload: options.workload, signal: options.signal }
        );
      } catch (error) {
        const failure = agentFailure(error, options.signal);

        if (
          attempt >= retries ||
          published ||
          !isRetryable(failure.kind) ||
          failure.resource === 'ai_capacity'
        )
          throw failure;
      }
    }
  }

  private async callOptions(
    agent: Agent<unknown, unknown>,
    input: unknown,
    prompt: string,
    maxSteps: number,
    options: AgentRunOptions
  ): Promise<AiCallOptions> {
    const runId = options.runId ?? crypto.randomUUID();
    const [language, model, override] = await Promise.all([
      this.preferences.language(),
      this.preferences.modelFor(agent.tier),
      this.invocations.model(agent.tier, { definition: agent, input })
    ]);
    const rules = await this.rules(agent);
    const capabilities = agent.tools.flatMap(toolCapabilities);
    const chatgpt: ChatGptCallOptions = {
      model: model ?? defaultChatGptModels[agent.tier],
      webSearch: agent.tools.some(isProviderTool)
    };
    const environment: AgentEnvironment = { runId, searchSources: options.searchSources };

    return {
      model: override ?? agent.tier,
      label: agent.name,
      instructions: withCapabilities(withRules(agent.instructions(language), rules), capabilities),
      prompt,
      tools: agent.tools.filter((tool) => !isProviderTool(tool)),
      caller: { request: environment },
      maxSteps,
      fallback: false,
      abortSignal: options.signal,
      providerOptions: { chatgpt: { ...chatgpt } },
      onUsage: (event) => this.recordUsage(runId, agent.name, chatgpt, event)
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
      model:
        provider === 'chatgpt' && chatgpt.model ? chatgpt.model : event.model.modelId,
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
    onToolProgress?: (progress: ToolProgress) => void
  ): Promise<string> {
    const stream = this.ai.streamText(call);
    const names = new Map<string, string>();
    const reader = stream.toUIMessageStream({ errorText: () => '' }).getReader();

    try {
      for (;;) {
        const { done, value } = await reader.read();

        if (done) break;

        const update = agentUpdate(value, names);

        if (update) publish(update);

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

export function withRules(instructions: string, rules: readonly string[]): string {
  return rules.length === 0
    ? instructions
    : `${instructions}\n\n${preferencesHeading}\n${rules.join('\n\n')}`;
}

export function withCapabilities(
  instructions: string,
  capabilities: readonly ToolCapability[]
): string {
  if (capabilities.length === 0) return instructions;

  const wiki = capabilities.map(
    ({ name, mutates, description, when, examples, limits }) =>
      `${name} (${mutates ? 'changes local data' : 'read only'}): ${description}\nWhen: ${when}\nExamples: ${examples.join(' | ')}\nLimits: ${limits}`
  );

  return `${instructions}\n\n${capabilitiesHeading}\n${wiki.join('\n\n')}`;
}

function completed(result: AiTextResult): void {
  if (result.finishReason !== 'stop')
    throw new StudyError('transient', 'Agent response did not complete');
}

function agentUpdate(chunk: UIMessageChunk, names: Map<string, string>): AgentUpdate | undefined {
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
      return {
        type: 'tool-finish',
        toolCallId: chunk.toolCallId,
        toolName: names.get(chunk.toolCallId) ?? '',
        outcome: 'success',
        output: traceDetail(chunk.output)
      };

    case 'tool-output-error':
      return {
        type: 'tool-finish',
        toolCallId: chunk.toolCallId,
        toolName: names.get(chunk.toolCallId) ?? '',
        outcome: 'failure'
      };

    default:
      return undefined;
  }
}

function httpFailure(status: number): ErrorKind {
  switch (status) {
    case 400:
    case 422:
      return 'invalid_input';
    case 401:
    case 403:
      return 'auth';
    case 402:
      return 'config';
    case 404:
      return 'model_unavailable';
    case 405:
      return 'unsupported';
    case 429:
      return 'rate_limited';
    default:
      return status >= 500 || status === 408 || status === 409 ? 'transient' : 'config';
  }
}

function studyCause(error: unknown, depth = 0): StudyError | undefined {
  if (depth > 8 || !error || typeof error !== 'object') return undefined;

  if (error instanceof StudyError) return error;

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
export function agentFailure(error: unknown, signal?: AbortSignal): StudyError {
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
