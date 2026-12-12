import type { LanguageModel } from 'ai';
import { z } from 'zod';

import { wire } from '../../src/api/wire.ts';
import { createControlledOperation } from './support/controlled-operation.ts';

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

type ModelV4 = Extract<LanguageModel, { readonly specificationVersion: 'v4' }>;

type CallOptions = Parameters<ModelV4['doGenerate']>[0];

type GenerateResult = Awaited<ReturnType<ModelV4['doGenerate']>>;

type StreamPart =
  Awaited<ReturnType<ModelV4['doStream']>>['stream'] extends ReadableStream<infer P> ? P : never;

const fixturePartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({
    type: z.literal('tool-call'),
    toolCallId: z.string(),
    toolName: z.string(),
    input: z.string()
  })
]);

export const fixtureGenerationSchema = z.array(fixturePartSchema).min(1);

type FixtureGeneration = z.output<typeof fixtureGenerationSchema>;

/** Adapts scripted generation from the test peer to the provider SDK. */
export function createFixtureModel(
  generate: (answered: boolean, signal?: AbortSignal) => Promise<FixtureGeneration>
): ModelV4 {
  const usage: GenerateResult['usage'] = {
    inputTokens: { total: 0, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 0, text: undefined, reasoning: undefined }
  };
  const respond = async (options: CallOptions): Promise<GenerateResult> => {
    const content = await generate(
      options.prompt.some((message) => message.role === 'tool'),
      options.abortSignal
    );
    const usesTools = content.some(({ type }) => type === 'tool-call');

    return {
      content,
      finishReason: { unified: usesTools ? 'tool-calls' : 'stop', raw: undefined },
      usage,
      warnings: []
    };
  };

  return {
    specificationVersion: 'v4',
    provider: 'study-testing',
    modelId: 'typed-mock',
    supportedUrls: {},
    doGenerate: respond,
    async doStream(options) {
      const response = await respond(options);
      const parts: StreamPart[] = [
        { type: 'stream-start', warnings: [] },
        ...response.content.flatMap((part): StreamPart[] => {
          if (part.type !== 'text') return part.type === 'tool-call' ? [part] : [];

          return [
            { type: 'text-start', id: 'output' },
            { type: 'text-delta', id: 'output', delta: part.text },
            { type: 'text-end', id: 'output' }
          ];
        }),
        { type: 'finish', finishReason: response.finishReason, usage: response.usage }
      ];

      return {
        stream: new ReadableStream({
          start(controller) {
            for (const part of parts) controller.enqueue(part);

            controller.close();
          }
        })
      };
    }
  };
}

/**
 * An agent or tool definition. Without `mode`, a definition whose `output` is absent or a string
 * answers in text, and any other answers with an object. The test peer selects a plan by `id`.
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
  readonly id?: string;
  state: 'queued' | 'reserved' | 'running' | 'settled';
  consume(input: unknown, signal?: AbortSignal): Promise<Json>;
}

/** Provider outputs must serialize directly to JSON using the declared schema. */
function encodeOutput<S extends z.ZodType>(schema: S, value: unknown): Json {
  const encoded = z.encode(schema, value as z.output<S>);
  const json = JSON.parse(JSON.stringify(encoded)) as Json;

  if (!Bun.deepEquals(z.decode(schema, json as z.input<S>), value, true))
    throw new TypeError('Value does not survive the target schema unchanged');

  return json;
}

const jsonInput = z.json();

function decodeFixtureInput<S extends z.ZodType>(schema: S, input: Json): z.output<S> {
  return z.decode(schema, wire.deserialize(input) as z.input<S>);
}

function fixtureInput<S extends z.ZodType>(schema: S, value: unknown) {
  const serialized = wire.serialize(z.encode(schema, value as z.output<S>));
  const encoded = jsonInput.parse(JSON.parse(JSON.stringify(serialized)));
  const decoded = decodeFixtureInput(schema, encoded);

  if (!Bun.deepEquals(decoded, value, true))
    throw new TypeError('Value does not survive the target schema unchanged');

  return { encoded, decoded };
}

/** Carries validated fixture input through the remote test peer without losing bigint IDs. */
export function encodeFixtureInput(schema: z.ZodType, value: unknown): Json {
  return fixtureInput(schema, value).encoded;
}

/**
 * Scripts one-shot expectations for agent and tool calls through the test peer. Inputs round-trip
 * through the wire and outputs use the declared schema's JSON encoding. Provider retries reuse
 * their invocation's outcome. Holds synchronize with real execution. The disposal hook checks for
 * unexpected and unused calls.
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
    perform: () => Json,
    hold = false,
    tools: readonly ScriptedTool[] = []
  ) {
    const expectedInput = fixtureInput<T['input']>(target.input, input).decoded;
    const operation = createControlledOperation<{ readonly input: z.output<T['input']> }, Json>(
      perform,
      {
        hold,
        onSettled: () => {
          plan.state = 'settled';
        }
      }
    );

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
      id: target.id,
      state: 'queued',
      async consume(actual, signal) {
        let decoded: z.output<T['input']>;

        try {
          decoded = fixtureInput<T['input']>(target.input, actual).decoded;
        } catch (cause) {
          return fail('AI mock received input outside the target schema', cause);
        }

        if (!Bun.deepEquals(decoded, expectedInput, true))
          return fail(`AI mock received unexpected input for ${target.id ?? 'the next call'}`);

        plan.state = 'running';

        return operation.run({ input: decoded }, signal);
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

  function reserve(id: string | undefined) {
    const plan = plans.find((candidate) => candidate.state === 'queued' && candidate.id === id);

    if (!plan) return fail(`AI mock received an unplanned call${id ? ` to ${id}` : ''}`);

    plan.state = 'reserved';

    return plan;
  }

  function generator(plan: Plan, input: unknown) {
    let outcome: Promise<Json> | undefined;

    async function text(signal?: AbortSignal) {
      signal?.throwIfAborted();
      // Provider retries belong to this logical invocation, never the next expectation.
      outcome ??= plan.consume(input, signal);
      const encoded = await outcome;

      signal?.throwIfAborted();

      const mode = modeOf(plan.definition);

      if (mode !== 'object' && typeof encoded !== 'string')
        return fail('Text agent mock output must encode as a string');

      return typeof encoded === 'string' && mode !== 'object' ? encoded : JSON.stringify(encoded);
    }

    // Scripted calls are requested once, before any tool result is in the prompt.
    return async (answered: boolean, signal?: AbortSignal): Promise<FixtureGeneration> => {
      const output = await text(signal);

      if (answered || plan.tools.every((tool) => tool.call.state !== 'queued'))
        return [{ type: 'text', text: output }];

      return plan.tools.map((tool, index) => {
        tool.call.state = 'requested';
        requested.push(tool.call);

        return {
          type: 'tool-call',
          toolCallId: `${plan.id ?? 'agent'}-tool-${index}`,
          toolName: tool.name,
          input: JSON.stringify(tool.params)
        };
      });
    };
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
      const output = encodeOutput(outputOf(target), options.output);

      return register(target, options.input, () => output, options.hold, options.tools);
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
    transport: {
      generate(id: string | undefined, input: Json) {
        const plan = reserve(id);

        return generator(plan, decodeFixtureInput(plan.inputSchema, input));
      },
      async tool(id: string | undefined, input: Json, signal: AbortSignal) {
        const scripted = requested.shift();

        if (scripted) {
          await scripted.operation.run(undefined, signal);

          return { run: true } as const;
        }

        const plan = reserve(id);
        const value = await plan.consume(decodeFixtureInput(plan.inputSchema, input), signal);

        return { value };
      }
    },
    verify,
    [Symbol.dispose]: verify
  };
}
