import type { LanguageModel } from 'ai';
import { z } from 'zod';

import { createControlledOperation } from './controlled-operation.ts';

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

type ModelV4 = Extract<LanguageModel, { readonly specificationVersion: 'v4' }>;

type CallOptions = Parameters<ModelV4['doGenerate']>[0];

type GenerateResult = Awaited<ReturnType<ModelV4['doGenerate']>>;

type StreamPart =
  Awaited<ReturnType<ModelV4['doStream']>>['stream'] extends ReadableStream<infer P> ? P : never;

/** Stream parts of a complete generation, in the order a provider emits them. */
function streamOf(response: GenerateResult): ReadableStream<StreamPart> {
  const parts: StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    ...response.content.flatMap((part): StreamPart[] =>
      part.type === 'text'
        ? [
            { type: 'text-start', id: 'output' },
            { type: 'text-delta', id: 'output', delta: part.text },
            { type: 'text-end', id: 'output' }
          ]
        : part.type === 'tool-call'
          ? [part]
          : []
    ),
    { type: 'finish', finishReason: response.finishReason, usage: response.usage }
  ];

  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(part);

      controller.close();
    }
  });
}

/** A model that exposes the same scripted generation through both provider methods. */
export function createMockModel(generate: ModelV4['doGenerate']): ModelV4 {
  return {
    specificationVersion: 'v4',
    provider: 'study-testing',
    modelId: 'typed-mock',
    supportedUrls: {},
    doGenerate: generate,
    doStream: async (options) => ({ stream: streamOf(await generate(options)) })
  };
}

/**
 * An agent or tool definition. Without `mode`, a definition whose `output` is absent or a string
 * answers in text, and any other answers with an object. A call matches a planned definition by identity, or by `id` and the
 * same input schema; a call that names no output schema matches any.
 */
interface Target {
  readonly id?: string;
  readonly input: z.ZodType;
  readonly output?: z.ZodType;
  readonly mode?: 'text' | 'object';
}

type OutputOf<T extends Target> =
  NonNullable<T['output']> extends z.ZodType ? z.output<NonNullable<T['output']>> : string;

const textOutput = z.string();

const outputOf = (target: Target): z.ZodType => target.output ?? textOutput;

const modeOf = (target: Target) =>
  target.mode ?? (target.output && !(target.output instanceof z.ZodString) ? 'object' : 'text');

interface Invocation {
  readonly definition: Target;
  readonly input: unknown;
}

/** A provider tool call the model requests before answering; the real tool executes it. */
interface ScriptedTool {
  readonly name: string;
  readonly params: Json;
  readonly hold?: boolean;
}

interface ScriptedCall {
  readonly name: string;
  readonly operation: ReturnType<typeof createControlledOperation<void, void>>;
  state: 'queued' | 'requested' | 'settled';
}

interface Plan {
  readonly definition: Target;
  readonly tools: readonly (ScriptedTool & { readonly call: ScriptedCall })[];
  readonly inputSchema: z.ZodType;
  readonly outputSchema: z.ZodType;
  readonly id?: string;
  state: 'queued' | 'reserved' | 'running' | 'settled';
  consume(input: unknown, signal?: AbortSignal): Promise<MockResult>;
}

interface MockResult {
  readonly value: unknown;
  readonly json: Json;
}

/** Values cross the provider boundary as JSON; anything the schema would drop or alter is rejected. */
function codec<S extends z.ZodType>(schema: S) {
  return {
    encode(value: unknown): Json {
      const encoded = z.encode(schema, value as z.output<S>);
      const json = JSON.parse(JSON.stringify(encoded)) as Json;

      if (!Bun.deepEquals(z.decode(schema, json as z.input<S>), value, true))
        throw new TypeError('Value does not survive the target schema unchanged');

      return json;
    },
    decode(value: Json): z.output<S> {
      return z.decode(schema, value as z.input<S>);
    }
  };
}

/** Object field order is irrelevant; arrays, absent fields and exact scalar values are not. */
function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;

  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(Reflect.get(value, key))}`)
      .join(',')}}`;

  return JSON.stringify(value);
}

function sameTarget(plan: Plan, call: Invocation) {
  const target = call.definition;

  return (
    plan.inputSchema === target.input &&
    (target.output === undefined || plan.outputSchema === target.output) &&
    (plan.definition === target || (plan.id !== undefined && plan.id === target.id))
  );
}

/**
 * Typed one-shot expectations for actual agent/tool definitions and decoded schema values.
 * Internal provider retries reuse their invocation's outcome. Unexpected and unused calls
 * fail verification; using scopes verify automatically. Registered values must round-trip
 * through their schema's JSON encoding so they can cross the provider boundary.
 * Hold/release synchronizes tests with real execution without sleeps or prompt matching.
 *
 * @example
 * using mock = createAiMock();
 * const module = await Test.createTestingModule({ imports: [SummariesModule] })
 *   .overrideProvider(AGENT_INVOCATIONS)
 *   .useValue(mock.runtime)
 *   .compile();
 * const next = mock.next(module.get(SummaryAgent), { input, output, hold: true });
 * // Start the real application operation, then synchronize its provider boundary:
 * await next.called;
 * next.release();
 */
export function createAiMock() {
  const plans: Plan[] = [];
  const failures: Error[] = [];
  const requested: ScriptedCall[] = [];

  function fail(message: string, cause?: unknown): never {
    const error = new Error(message, { cause });

    failures.push(error);

    throw error;
  }

  function register<T extends Target>(
    target: T,
    input: z.output<T['input']>,
    perform: () => MockResult,
    hold = false,
    tools: readonly ScriptedTool[] = []
  ) {
    const inputCodec = codec<T['input']>(target.input);
    const expectedInput = canonical(inputCodec.encode(input));
    const operation = createControlledOperation<
      { readonly input: z.output<T['input']> },
      MockResult
    >(perform, {
      hold,
      onSettled: () => {
        plan.state = 'settled';
      }
    });

    const scripted = tools.map((tool) => {
      const call: ScriptedCall = {
        name: tool.name,
        state: 'queued',
        operation: createControlledOperation<void, void>(() => {}, {
          hold: tool.hold,
          onSettled: () => {
            call.state = 'settled';
          }
        })
      };

      return { ...tool, call };
    });
    const plan: Plan = {
      definition: target,
      tools: scripted,
      inputSchema: target.input,
      outputSchema: outputOf(target),
      id: target.id,
      state: 'queued',
      async consume(actual, signal) {
        let encoded: Json;

        try {
          encoded = inputCodec.encode(actual);
        } catch (cause) {
          return fail('AI mock received input outside the target schema', cause);
        }

        if (canonical(encoded) !== expectedInput)
          return fail('AI mock received unexpected input for the next call');

        plan.state = 'running';

        return operation.run({ input: inputCodec.decode(encoded) }, signal);
      }
    };

    plans.push(plan);

    return {
      called: operation.called,
      release: operation.release,
      aborted: operation.aborted,
      tools: scripted.map(({ call: { operation: tool } }) => ({
        called: tool.called,
        release: tool.release,
        aborted: tool.aborted
      }))
    };
  }

  function reserve(call: Invocation) {
    const plan = plans.find(
      (candidate) => candidate.state === 'queued' && sameTarget(candidate, call)
    );

    if (!plan) return fail('AI mock received an unplanned agent or tool call');

    plan.state = 'reserved';

    return plan;
  }

  async function consume(call: Invocation, signal?: AbortSignal) {
    signal?.throwIfAborted();

    return reserve(call).consume(call.input, signal);
  }

  function model(call: Invocation): ModelV4 {
    const plan = reserve(call);
    let outcome: Promise<MockResult> | undefined;

    async function text(signal?: AbortSignal) {
      signal?.throwIfAborted();
      // Provider retries belong to this logical invocation, never the next expectation.
      outcome ??= plan.consume(call.input, signal);
      const { json: encoded } = await outcome;

      signal?.throwIfAborted();

      const mode = modeOf(plan.definition);

      if (mode !== 'object' && typeof encoded !== 'string')
        return fail('Text agent mock output must encode as a string');

      return typeof encoded === 'string' && mode !== 'object' ? encoded : JSON.stringify(encoded);
    }

    const usage: GenerateResult['usage'] = {
      inputTokens: { total: 0, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 0, text: undefined, reasoning: undefined }
    };

    // Scripted calls are requested once, before any tool result is in the prompt.
    async function respond(options: CallOptions): Promise<GenerateResult> {
      const output = await text(options.abortSignal);
      const answered = options.prompt.some((message) => message.role === 'tool');

      if (answered || plan.tools.every((tool) => tool.call.state !== 'queued'))
        return {
          content: [{ type: 'text', text: output }],
          finishReason: { unified: 'stop', raw: undefined },
          usage,
          warnings: []
        };

      return {
        content: plan.tools.map((tool, index) => {
          tool.call.state = 'requested';
          requested.push(tool.call);

          return {
            type: 'tool-call',
            toolCallId: `${plan.id ?? 'agent'}-tool-${index}`,
            toolName: tool.name,
            input: JSON.stringify(tool.params)
          };
        }),
        finishReason: { unified: 'tool-calls', raw: undefined },
        usage,
        warnings: []
      };
    }

    return createMockModel(respond);
  }

  function verify() {
    const unfinished = [
      ...plans
        .filter((plan) => plan.state !== 'settled')
        .map((plan) => new Error(`AI mock expectation ${plan.id ?? 'tool'} is ${plan.state}`)),
      ...plans.flatMap((plan) =>
        plan.tools
          .filter((tool) => tool.call.state !== 'settled')
          .map((tool) => new Error(`AI mock tool call ${tool.name} is ${tool.call.state}`))
      )
    ];

    if (failures.length || unfinished.length)
      throw new AggregateError([...failures, ...unfinished], 'AI mock verification failed');
  }

  return {
    next<T extends Target>(
      target: T,
      options: {
        readonly input: NoInfer<z.output<T['input']>>;
        readonly output: NoInfer<OutputOf<T>>;
        readonly hold?: boolean;
        /** Requested in one provider round before the output; each runs the real tool in order. */
        readonly tools?: readonly ScriptedTool[];
      }
    ) {
      const outputCodec = codec(outputOf(target));
      const output = outputCodec.encode(options.output);

      return register(
        target,
        options.input,
        () => ({ value: outputCodec.decode(output), json: output }),
        options.hold,
        options.tools
      );
    },
    failNext<T extends Target>(
      target: T,
      options: {
        readonly input: NoInfer<z.output<T['input']>>;
        readonly error: Error;
        readonly hold?: boolean;
      }
    ) {
      if (!(options.error instanceof Error))
        throw new TypeError('AI mock failures require an Error');

      return register(
        target,
        options.input,
        () => {
          throw options.error;
        },
        options.hold
      );
    },
    /** Resolve calls from a subprocess through the schema registered by the test. */
    remoteModel(id: string | undefined, input: Json) {
      const plan = plans.find((entry) => entry.state === 'queued' && entry.id === id);

      if (!plan) return fail(`No model expectation for ${id}`);

      return model({ definition: plan.definition, input: codec(plan.inputSchema).decode(input) });
    },
    async remoteTool(id: string | undefined, input: Json, signal: AbortSignal) {
      const scripted = requested.shift();

      if (scripted) {
        await scripted.operation.run(undefined, signal);

        return { run: true as const };
      }

      const plan = plans.find((entry) => entry.state === 'queued' && entry.id === id);

      if (!plan) return fail(`No tool expectation for ${id}`);

      const result = await consume(
        { definition: plan.definition, input: codec(plan.inputSchema).decode(input) },
        signal
      );

      return { value: result.json };
    },
    runtime: {
      model: async (_tier: unknown, call: Invocation) => model(call),
      async executeTool(call: Invocation, actual: () => Promise<unknown>, signal?: AbortSignal) {
        const scripted = requested.shift();

        if (scripted) {
          await scripted.operation.run(undefined, signal);

          return actual();
        }

        return (await consume(call, signal)).value;
      }
    },
    verify,
    [Symbol.dispose]: verify
  };
}
