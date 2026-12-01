/** @file Tests validated agent generation, streaming, tools, provider failures and the awaited agent runner. */

import {
  agentRunIdSchema,
  failureSchema,
  AgentRule,
  StudyError,
  defaultAgentRules,
  titledFlashcardsGenerationOutputSchema
} from '@study/contracts';
import { workflow_agent_progress } from '@study/db';
import { test } from '@study/testing';
import { Effect, Fiber, Result, Schema, Stream } from 'effect';
import { TestClock } from 'effect/testing';
import { Workflow, WorkflowEngine } from 'effect/workflow';

import { makeAdmission } from '#server/platform/ai/admission';
import { Agents, generateAgent, layer, streamAgent } from '#server/platform/ai/agents';
import type { AgentProgress, AgentsConfig } from '#server/platform/ai/agents';
import type { AiModel } from '#server/platform/ai/model';
import { createChatGptModel } from '#server/platform/ai/providers/chatgpt/model';
import { AuthManager } from '#server/platform/ai/providers/chatgpt/session';
import { deepseek } from '#server/platform/ai/providers/deepseek';
import { ProcedureTraceScope } from '#server/platform/ai/trace';
import { ServerContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import { agentRunner } from '#server/platform/definitions/agent-generation';
import { defineAgent, defineTool } from '#server/platform/definitions/define-agent';
import {
  defineProcedure,
  procedureTool,
  runProcedure
} from '#server/platform/definitions/define-procedure';
import { asyncOperation } from '#server/platform/definitions/define-service';
import { normalizeError } from '#server/platform/errors/classify-error';
import { observeAgentProgress } from '#server/platform/workflows/agent-progress';
import { WorkflowConfiguration } from '#server/platform/workflows/configuration';
import { workflowEngineLayer } from '#server/platform/workflows/engine';
import { admitTestExecution } from '#testing/workflow-admission';

const definition = defineAgent({
  id: 'reply',
  customRules: [AgentRule.Replies],
  input: Schema.String,
  output: Schema.String,
  model: 'tiny',
  instructions: 'Reply',
  prompt: (input) => input
});

const objectDefinition = defineAgent({
  ...definition,
  id: 'object',
  output: Schema.Struct({ count: Schema.Number }),
  instructions: 'Count',
  mode: 'object'
});

/** Supply the required Responses wire envelope while cases focus on the event under test. */
function eventJson(value: unknown): string {
  const event = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown))(value);

  if (event.type === 'response.output_text.delta')
    return JSON.stringify({ output_index: 0, content_index: 0, ...event });

  if (event.response && typeof event.response === 'object')
    return JSON.stringify({
      ...event,
      response: { id: 'response', model: 'test', created_at: 1, output: [], ...event.response }
    });

  if (
    event.item &&
    typeof event.item === 'object' &&
    'type' in event.item &&
    event.item.type === 'message'
  )
    return JSON.stringify({
      ...event,
      item: { role: 'assistant', content: [], status: 'completed', ...event.item }
    });

  return JSON.stringify(event);
}

const sse = (event: unknown) => `data: ${eventJson(event)}\n\n`;

const sseHeaders = { headers: { 'content-type': 'text/event-stream' } };

const messageAdded = {
  type: 'response.output_item.added',
  output_index: 0,
  item: { type: 'message', id: 'm' }
};

const textDelta = (delta: string) => ({ type: 'response.output_text.delta', item_id: 'm', delta });

const completed = { type: 'response.completed', response: {} };

const eventsResponse = (events: unknown[]) => new Response(events.map(sse).join(''), sseHeaders);

const send = (text: string) => eventsResponse([messageAdded, textDelta(text), completed]);

/** Adds and completes one provider output item, such as a function or web search call. */
const outputItem = (item: object, index = 0) => [
  { type: 'response.output_item.added', output_index: index, item },
  { type: 'response.output_item.done', output_index: index, item: { ...item, status: 'completed' } }
];

const functionCall = (name: string, input: unknown, callId = 'call1', id = 'item') => ({
  type: 'function_call',
  id,
  call_id: callId,
  name,
  arguments: JSON.stringify(input)
});

/** An event stream that sends `events` at once and stays open until the case pushes or finishes it. */
function openResponse(...events: unknown[]) {
  const encoder = new TextEncoder();
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(
    new ReadableStream({
      start(controller) {
        stream = controller;
      }
    }),
    sseHeaders
  );
  const push = (...more: unknown[]) => {
    for (const event of more) stream.enqueue(encoder.encode(sse(event)));
  };

  push(...events);

  return {
    response,
    push,
    finish: (...more: unknown[]) => {
      push(...more);
      stream.close();
    }
  };
}

type OpenResponse = ReturnType<typeof openResponse>;

type AgentsLayer = ReturnType<typeof layer>;

const agents = (config: Pick<AgentsConfig, 'model'> & Partial<AgentsConfig>) =>
  layer({
    language: 'en',
    rules: Effect.succeed(defaultAgentRules),
    searchSources: () => Effect.succeed([]),
    ...config
  });

const fixedModel = (model: AiModel, config: Partial<AgentsConfig> = {}) =>
  agents({ model: () => Effect.succeed(model), ...config });

const mockAgents = (mock: ReturnType<test.server.Context['createAiMock']>) =>
  agents({
    model: (tier, call) => mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError))
  });

function usageRecorder() {
  const records: Parameters<NonNullable<AgentsConfig['recordUsage']>>[0][] = [];
  const recordUsage: NonNullable<AgentsConfig['recordUsage']> = (record) =>
    Effect.sync(() => {
      records.push(record);
    });

  return { records, recordUsage };
}

/** Serves `handler` as the ChatGPT Responses peer of a signed-in model for one case. */
async function peer(
  handler: (req: Request, body: string) => Response | Promise<Response>,
  run: (serve: (config?: Partial<AgentsConfig>) => AgentsLayer) => Promise<unknown>
) {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (req) => handler(req, await req.text())
  });
  const auth = new AuthManager({ issuer: server.url.origin, saveRefresh: async () => {} });

  try {
    await auth.replace(
      { subject: 'u', clientId: 'c', sharing: true, refreshToken: 'r' },
      { accessToken: 'a', expiresIn: 3600 }
    );
    const model = createChatGptModel({ auth, modelId: 'test', baseUrl: server.url.origin });

    await run((config) => fixedModel(model, config));
  } finally {
    await auth.dispose();
    await server.stop(true);
  }
}

test.server.stable(
  'generates validated output through the Responses provider',
  async ({ expect }) => {
    const observe: NonNullable<AgentsConfig['observe']> = (observation) =>
      Effect.sync(() => {
        expect(observation.phase).toBe('generating');
        expect(observation.trace).toMatchObject({
          kind: 'agent',
          purpose: 'agent',
          parentRunId: 'parent',
          parentToolCallId: 'call',
          attempt: 1,
          startedAtMs: expect.any(BigInt),
          input: { text: '"cells"', truncated: false }
        });

        if (observation.event.type === 'complete')
          expect(observation.event.output).toEqual({ text: '"Biology"', truncated: false });
      });

    await peer(
      () => send('Biology'),
      async (serve) => {
        expect(
          await Effect.runPromise(
            generateAgent(definition, 'cells').pipe(
              Effect.provideService(ProcedureTraceScope, {
                parentRunId: agentRunIdSchema.make('parent'),
                parentToolCallId: 'call',
                depth: 1,
                path: '/parent'
              }),
              Effect.provide(serve({ observe }))
            )
          )
        ).toBe('Biology');
      }
    );
  }
);

test.server.stable(
  'the harness publishes partial output before generation completes',
  async ({ expect }) => {
    const sawDelta = Promise.withResolvers<void>();
    const observed: string[] = [];
    let stream!: OpenResponse;
    const observe: NonNullable<AgentsConfig['observe']> = (observation) =>
      Effect.sync(() => {
        observed.push(observation.event.type);

        if (observation.event.type === 'text-delta') sawDelta.resolve();
      });

    await peer(
      () => (stream = openResponse(messageAdded, textDelta('First'))).response,
      async (serve) => {
        let complete = false;
        const running = Effect.runPromise(
          generateAgent(definition, 'x').pipe(Effect.provide(serve({ observe })))
        ).then((text) => {
          complete = true;

          return text;
        });

        try {
          await sawDelta.promise;
          expect(complete).toBe(false);
          expect(observed).toStrictEqual(['start', 'text-delta']);
        } finally {
          stream.finish(completed);
        }

        expect(await running).toBe('First');
        expect(observed).toStrictEqual(['start', 'text-delta', 'complete']);
      }
    );
  }
);

for (const output of ['{"count":"wrong"}', 'not valid JSON'])
  test.server.stable(
    `rejects malformed structured output ${output} and still records provider usage`,
    async ({ expect }) => {
      const { records, recordUsage } = usageRecorder();

      await peer(
        () => send(output),
        async (serve) => {
          const exit = await Effect.runPromise(
            Effect.exit(
              generateAgent(objectDefinition, 'count').pipe(Effect.provide(serve({ recordUsage })))
            )
          );

          expect(exit._tag).toBe('Failure');
          expect(records).toEqual([
            expect.objectContaining({ input: 0, output: 0, incomplete: true })
          ]);
        }
      );
    }
  );

test.server.stable(
  'batches preview writes without delaying direct deltas or losing the final text',
  async ({ expect }) => {
    let stream!: OpenResponse;
    const first = Promise.withResolvers<void>();
    const directBurst = Promise.withResolvers<void>();
    const previews: string[] = [];
    const direct: string[] = [];
    const expected = `First${'x'.repeat(50)}`;
    const receive = (event: AgentProgress<string>) =>
      Effect.sync(() => {
        if (event.type !== 'text-delta') return;

        direct.push(event.text);

        if (direct.join('') === expected) directBurst.resolve();
      });
    const observe: NonNullable<AgentsConfig['observe']> = (observation) =>
      Effect.sync(() => {
        if (observation.event.type !== 'text-delta') return;

        previews.push(observation.event.text);

        if (previews.join('') === 'First') first.resolve();
      });
    const verify = Effect.gen(function* () {
      const running = yield* streamAgent(definition, 'x').pipe(
        Stream.tap(receive),
        Stream.runLast,
        Effect.forkChild
      );

      try {
        yield* Effect.promise(() => first.promise);
        stream.push(...Array.from({ length: 50 }, () => textDelta('x')));

        // Synchronize with real SSE delivery before advancing the preview clock.
        yield* Effect.promise(() => directBurst.promise);
        expect(previews).toEqual(['First']);
        expect(direct).toHaveLength(51);

        yield* TestClock.adjust('100 millis');
        expect(previews).toEqual(['First', 'x'.repeat(50)]);
      } finally {
        stream.finish(textDelta('tail'), completed);
        yield* Fiber.join(running);
      }

      expect(previews.join('')).toBe(`${expected}tail`);
    });

    await peer(
      () => (stream = openResponse(messageAdded, textDelta('First'))).response,
      (serve) =>
        Effect.runPromise(
          verify.pipe(Effect.provide(serve({ observe })), Effect.provide(TestClock.layer()))
        )
    );
  }
);

const sourcesAgent = defineAgent({
  ...definition,
  tools: {
    sources: defineTool({
      description: 'Find sources',
      wiki: { when: 'Find evidence.', examples: ['Find cells.'], limits: 'Captured sources only.' },
      output: Schema.Array(
        Schema.Struct({ id: Schema.String, name: Schema.String, text: Schema.String })
      ),
      mutates: false,
      input: Schema.Struct({ query: Schema.String }),
      execute: (input, environment) =>
        environment.searchSources(
          Schema.decodeUnknownSync(Schema.Struct({ query: Schema.String }))(input).query
        )
    })
  }
});

for (const intercepted of [false, true])
  test.server.stable(
    `executes a validated source tool with runtime adapter ${intercepted}`,
    async ({ createAiMock, expect }) => {
      using mock = createAiMock();
      const source = { id: '1', name: 'notes', text: 'Cells use energy' };
      const bodies: string[] = [];
      const queries: string[] = [];
      const observed: string[] = [];

      if (intercepted)
        mock.next(sourcesAgent.tools.sources, { input: { query: 'cell' }, output: [source] });

      await peer(
        (_req, body) => {
          bodies.push(body);

          return bodies.length === 1
            ? eventsResponse([
                ...outputItem(functionCall('sources', { query: 'cell' }, 'call1', 'item1')),
                completed
              ])
            : send('Cells use energy.');
        },
        async (serve) => {
          const output = await Effect.runPromise(
            generateAgent(sourcesAgent, 'x').pipe(
              Effect.provide(
                serve({
                  observe: (observation) =>
                    Effect.sync(() => {
                      observed.push(observation.event.type);
                    }),
                  executeTool: intercepted
                    ? (call, execute) =>
                        mock.runtime
                          .executeTool(call, execute)
                          .pipe(Effect.mapError(normalizeError))
                    : undefined,
                  searchSources: (query) => {
                    queries.push(query);

                    return Effect.succeed([source]);
                  }
                })
              )
            )
          );

          expect(output).toBe('Cells use energy.');
          expect(queries).toStrictEqual(intercepted ? [] : ['cell']);
          expect(bodies[1]).toMatch(/Cells use energy/);
          expect(observed).toStrictEqual([
            'start',
            'tool-start',
            'tool-finish',
            'text-delta',
            'complete'
          ]);
        }
      );
    }
  );

test.server.stable(
  'streams a delta before the provider completes, then fails a truncated response without retrying',
  async ({ expect }) => {
    let calls = 0;
    let stream!: OpenResponse;
    const seen: AgentProgress<string>[] = [];
    // End the response without completion only once the delta reached the consumer.
    const receive = (event: AgentProgress<string>) =>
      Effect.sync(() => {
        seen.push(event);
        stream.finish();
      });

    await peer(
      () => {
        calls++;

        return (stream = openResponse(messageAdded, textDelta('partial'))).response;
      },
      async (serve) => {
        await expect(
          Effect.runPromise(
            streamAgent(definition, 'x', { maxRetries: 3 }).pipe(
              Stream.tap(receive),
              Stream.runDrain,
              Effect.provide(serve())
            )
          )
        ).rejects.toThrow();
        expect(seen).toStrictEqual([{ type: 'text-delta', text: 'partial' }]);
        expect(calls).toBe(1);
      }
    );
  }
);

test.server.stable(
  'retries rate-limited requests up to the configured limit',
  async ({ expect }) => {
    let calls = 0;

    await peer(
      () => (++calls === 1 ? new Response(null, { status: 429 }) : send('ok')),
      async (serve) => {
        expect(
          await Effect.runPromise(
            generateAgent(definition, 'x', { maxRetries: 1 }).pipe(Effect.provide(serve()))
          )
        ).toBe('ok');
        expect(calls).toBe(2);
      }
    );
  }
);

test.server.stable(
  'fails a rate-limited request with the typed provider error and no implicit retry',
  async ({ expect }) => {
    let calls = 0;

    await peer(
      () => {
        calls++;

        return new Response(null, { status: 429 });
      },
      async (serve) => {
        const error = await Effect.runPromise(
          Effect.flip(generateAgent(definition, 'x')).pipe(Effect.provide(serve()))
        );

        expect(error).toMatchObject({ kind: 'rate_limited', name: 'ChatGptRequestError' });
        expect(calls).toBe(1);
      }
    );
  }
);

test.server.stable('cancellation after a delta never publishes completion', async ({ expect }) => {
  let stream!: OpenResponse;
  const seen: AgentProgress<string>[] = [];
  const controller = new AbortController();
  const receiveAndCancel = (event: AgentProgress<string>) =>
    Effect.sync(() => {
      seen.push(event);
      controller.abort();

      try {
        stream.finish(completed);
      } catch {
        /* cancelled by client */
      }
    });

  await peer(
    () => (stream = openResponse(messageAdded, textDelta('partial'))).response,
    async (serve) => {
      const running = Effect.runPromise(
        streamAgent(definition, 'x').pipe(
          Stream.tap(receiveAndCancel),
          Stream.runDrain,
          Effect.provide(serve())
        ),
        { signal: controller.signal }
      );

      await expect(running).rejects.toThrow();
      expect(seen).toStrictEqual([{ type: 'text-delta', text: 'partial' }]);
    }
  );
});

test.server.stable(
  'rejects empty model output without publishing completion',
  async ({ createAiMock, expect }) => {
    using mock = createAiMock();

    mock.next(definition, { input: 'x', output: '' });
    const seen: AgentProgress<string>[] = [];

    await expect(
      Effect.runPromise(
        streamAgent(definition, 'x').pipe(
          Stream.tap((event) => Effect.sync(() => seen.push(event))),
          Stream.runDrain,
          Effect.provide(mockAgents(mock))
        )
      )
    ).rejects.toThrow();
    expect(seen.some((event) => event.type === 'complete')).toBe(false);
  }
);

test.server.stable('preserves note history in the native reply request', async ({ expect }) => {
  const { replyAgent } = await import('#server/features/notes/agents/reply');
  let body = '';

  await peer(
    (_req, request) => {
      body = request;

      return send('read');
    },
    async (serve) => {
      const messages = [
        { role: 'user' as const, content: 'Earlier request' },
        { role: 'assistant' as const, content: 'Earlier answer' },
        { role: 'user' as const, content: 'Read these' }
      ];

      expect(
        await Effect.runPromise(
          generateAgent(replyAgent, { messages }).pipe(Effect.provide(serve()))
        )
      ).toBe('read');

      for (const value of ['Earlier request', 'Earlier answer', 'Read these'])
        expect(body).toContain(value);

      const request = JSON.parse(body);

      expect(request.tools).toContainEqual({ type: 'web_search' });
      expect(request.tools).toContainEqual(
        expect.objectContaining({ type: 'function', name: 'sources' })
      );
    }
  );
});

test.server.stable(
  'the Assistant keeps its local tools without gaining web search',
  async ({ resources, expect }) => {
    const { assistantAgent } = await import('#server/features/notes/agents/assistant');
    const store = new ServerContext(await resources.openDb());

    resources.dispose(() => store.close());
    let body = '';

    await peer(
      (_req, request) => {
        body = request;

        return send('Local answer');
      },
      async (serve) => {
        await Effect.runPromise(
          generateAgent(assistantAgent, {
            messages: [{ role: 'user', content: 'Search online' }]
          }).pipe(Effect.provide(serve()), Effect.provideService(Database, { store }))
        );
        const tools = JSON.parse(body).tools;

        expect(tools.length).toBeGreaterThan(0);
        expect(tools.every((tool: { type: string }) => tool.type === 'function')).toBe(true);
      }
    );
  }
);

test.server.stable(
  'native web search completes inside the reply request without a local search executor',
  async ({ expect }) => {
    const { replyAgent } = await import('#server/features/notes/agents/reply');
    const answer = 'Verified with [OpenAI](https://openai.com/).';
    let requests = 0;

    await peer(
      () => {
        requests++;

        return eventsResponse([
          ...outputItem({
            type: 'web_search_call',
            id: 'search-1',
            status: 'completed',
            action: {
              type: 'search',
              query: 'OpenAI',
              sources: [{ type: 'url', url: 'https://openai.com/' }]
            }
          }),
          { ...messageAdded, output_index: 1 },
          textDelta(answer),
          completed
        ]);
      },
      async (serve) => {
        expect(
          await Effect.runPromise(
            generateAgent(replyAgent, {
              messages: [{ role: 'user', content: 'Check online' }]
            }).pipe(Effect.provide(serve()))
          )
        ).toBe(answer);
        expect(requests).toBe(1);
      }
    );
  }
);

test.server.stable(
  'agents without a web search declaration never receive native web search',
  async ({ expect }) => {
    let body = '';

    await peer(
      (_req, request) => {
        body = request;

        return send('Local answer');
      },
      async (serve) => {
        await Effect.runPromise(
          generateAgent(definition, 'Search online').pipe(Effect.provide(serve()))
        );
        expect(JSON.parse(body).tools ?? []).not.toContainEqual(
          expect.objectContaining({ type: 'web_search' })
        );
      }
    );
  }
);

test.server.stable(
  'transcribes image and PDF bytes through the native vision API',
  async ({ expect }) => {
    const { visionTranscriptionAgent } =
      await import('#server/features/sources/agents/vision-transcription');

    for (const [mime, expected] of [
      ['image/png', 'input_image'],
      ['application/pdf', 'input_file']
    ] as const) {
      let body = '';

      await peer(
        (_req, request) => {
          body = request;

          return send(
            JSON.stringify({ pages: [{ page: 1, blocks: [{ kind: 'paragraph', text: 'read' }] }] })
          );
        },
        async (serve) => {
          const result = await Effect.runPromise(
            generateAgent(visionTranscriptionAgent, {
              prompt: 'Transcribe page 1',
              data: new Uint8Array([1, 2, 3]),
              mediaType: mime
            }).pipe(Effect.provide(serve()))
          );

          expect(result.pages[0].blocks[0].text).toBe('read');
          expect(body).toMatch(new RegExp(expected));
        }
      );
    }
  }
);

test.server.stable(
  'rejects invalid input and request limits before making a provider request',
  async ({ createAiMock, expect }) => {
    using mock = createAiMock();
    const flip = <A>(request: Effect.Effect<A, StudyError, Agents>) =>
      Effect.runPromise(Effect.flip(request).pipe(Effect.provide(mockAgents(mock))));

    for (const options of [
      { maxSteps: 0 },
      { maxSteps: 21 },
      { maxRetries: -1 },
      { maxRetries: 6 }
    ])
      expect((await flip(generateAgent(definition, 'x', options))).kind).toBe('invalid_input');

    const nesting = await flip(
      generateAgent(definition, 'x').pipe(
        Effect.provideService(ProcedureTraceScope, { parentRunId: null, path: '/full', depth: 16 })
      )
    );

    expect(nesting.kind).toBe('invalid_input');

    // Decoder exceptions stay typed input failures without leaking their private message.
    const guarded = defineAgent({
      ...definition,
      input: Schema.Struct({ prompt: Schema.String }),
      prompt: (input) => input.prompt
    });
    const throwing = {
      get prompt(): string {
        throw new Error('private decoder failure');
      }
    };

    expect(await flip(generateAgent(guarded, throwing))).toMatchObject({
      kind: 'invalid_input',
      message: 'Invalid agent input'
    });
  }
);

test.server.stable(
  'canonical quiz agent accepts exactly one correct choice and rejects inconsistent answers',
  async ({ expect }) => {
    const { quizAgent } = await import('#server/features/materials/agents/quiz');
    let validAnswer = true;
    let requests = 0;

    await peer(
      () => {
        requests++;

        return send(
          JSON.stringify({
            kind: 'quiz',
            questions: [
              {
                kind: 'single_choice',
                prompt: 'q',
                choices: [
                  { text: 'a', isCorrect: validAnswer },
                  { text: 'b', isCorrect: false }
                ],
                explanation: 'e'
              }
            ]
          })
        );
      },
      async (serve) => {
        const run = () =>
          Effect.runPromise(
            generateAgent({ ...quizAgent, context: undefined }, { prompt: 'Ask a question' }).pipe(
              Effect.provide(serve())
            )
          );

        expect((await run()).questions[0]?.kind).toBe('single_choice');
        validAnswer = false;
        await expect(run()).rejects.toThrow();
        expect(requests).toBe(2);
      }
    );
  }
);

test.server.stable(
  'generic model request checks fail in the typed lane before provider work',
  async ({ expect }) => {
    let calls = 0;

    await peer(
      () => {
        calls++;

        return send('unexpected');
      },
      async (serve) => {
        const failure = await Effect.runPromise(
          Effect.flip(
            generateAgent(definition, 'question', {
              preflight: Effect.fail(new StudyError('cancelled', 'Ownership lost'))
            })
          ).pipe(Effect.provide(serve()))
        );

        expect(failure.kind).toBe('cancelled');
        expect(calls).toBe(0);
      }
    );
  }
);

test.server.stable(
  'slow consumers receive all large deltas and the validated completion',
  async ({ expect }) => {
    const delta = 'x'.repeat(4096);
    const count = 80;

    await peer(
      () => {
        const events = [
          messageAdded,
          ...Array.from({ length: count }, () => textDelta(delta)),
          completed
        ];
        let index = 0;

        return new Response(
          new ReadableStream({
            pull(controller) {
              if (index === events.length) controller.close();
              else controller.enqueue(new TextEncoder().encode(sse(events[index++])));
            }
          }),
          sseHeaders
        );
      },
      async (serve) => {
        const events = await Effect.runPromise(
          streamAgent(definition, 'x').pipe(
            Stream.tap(() => Effect.sleep('1 millis')),
            Stream.runCollect,
            Effect.provide(serve())
          )
        );
        const deltas = events.filter((event) => event.type === 'text-delta');

        expect(deltas.map((event) => event.text).join('')).toBe(delta.repeat(count));
        expect(events.at(-1)).toStrictEqual({ type: 'complete', output: delta.repeat(count) });
      }
    );
  }
);

test.server.stable(
  'local interruption closes the request without retries or durable cancellation',
  async ({ expect }) => {
    let calls = 0;
    const requested = Promise.withResolvers<void>();
    const closed = Promise.withResolvers<void>();
    const observed: string[] = [];
    const observe: NonNullable<AgentsConfig['observe']> = (observation) =>
      Effect.sync(() => {
        observed.push(observation.event.type);
      });

    await peer(
      (req) => {
        calls++;
        req.signal.addEventListener('abort', () => closed.resolve(), { once: true });
        requested.resolve();

        return openResponse().response;
      },
      async (serve) => {
        const controller = new AbortController();
        const running = Effect.runPromise(
          streamAgent(definition, 'x', { maxRetries: 3 }).pipe(
            Stream.runDrain,
            Effect.provide(serve({ observe }))
          ),
          { signal: controller.signal }
        );

        await requested.promise;
        controller.abort();
        await expect(running).rejects.toThrow();
        await closed.promise;
        expect(calls).toBe(1);
        expect(observed).toStrictEqual(['start']);
      }
    );
  }
);

test.server.stable(
  'injects only selected rules, composes title rules and reloads preferences for each run',
  async ({ expect }) => {
    let rules = {
      ...defaultAgentRules,
      quizzes: 'Use application questions.',
      titles: 'Use descriptive titles.',
      pages: 'UNRELATED DOCUMENT RULE'
    };
    const bodies: string[] = [];
    const agent = defineAgent({
      ...definition,
      customRules: [AgentRule.Quizzes, AgentRule.Titles],
      instructions: (language) => `Base instructions in ${language}`
    });

    await peer(
      (_req, body) => {
        bodies.push(body);

        return send('ok');
      },
      async (serve) => {
        const configured = serve({ rules: Effect.sync(() => rules) });
        const run = () =>
          Effect.runPromise(generateAgent(agent, 'question').pipe(Effect.provide(configured)));

        await run();
        expect(bodies[0]).toContain('Base instructions in en');
        expect(bodies[0]).toContain('Use application questions.');
        expect(bodies[0]).toContain('Use descriptive titles.');
        expect(bodies[0]).not.toContain('UNRELATED DOCUMENT RULE');
        rules = { ...rules, quizzes: 'Updated quiz preference.', titles: '   ' };
        await run();
        expect(bodies[1]).toContain('Updated quiz preference.');
        expect(bodies[1]).not.toContain('Use application questions.');
        expect(bodies[1]).not.toContain('Use descriptive titles.');
        rules = defaultAgentRules;
        await run();
        expect(bodies[2]).not.toContain('User preferences');
        expect(bodies[2]).toContain('Base instructions in en');
      }
    );
  }
);

test.server.stable(
  'retains provider-reported tokens when ChatGPT truncates a response',
  async ({ expect }) => {
    const { records, recordUsage } = usageRecorder();

    await peer(
      () =>
        eventsResponse([
          messageAdded,
          textDelta('Partial answer'),
          {
            type: 'response.incomplete',
            response: {
              incomplete_details: { reason: 'max_output_tokens' },
              usage: {
                input_tokens: 100,
                output_tokens: 20,
                total_tokens: 120,
                input_tokens_details: { cached_tokens: 80 },
                output_tokens_details: { reasoning_tokens: 5 }
              }
            }
          }
        ]),
      async (serve) => {
        const exit = await Effect.runPromise(
          Effect.exit(
            generateAgent(definition, 'cells').pipe(Effect.provide(serve({ recordUsage })))
          )
        );

        expect(exit._tag).toBe('Failure');
        expect(records).toEqual([
          expect.objectContaining({
            input: 100,
            output: 20,
            cacheRead: 80,
            reasoning: 5,
            incomplete: false
          })
        ]);
      }
    );
  }
);

test.server.stable(
  'decodes JSON optional identifiers in structured agent output before publication',
  async ({ expect }) => {
    const generated = {
      title: 'Cells',
      content: {
        kind: 'flashcards',
        cards: [
          { cardId: null, front: 'Nucleus?', back: 'Stores DNA' },
          { cardId: '7', front: 'Ribosome?', back: 'Makes proteins' }
        ]
      }
    };

    await peer(
      () => send(JSON.stringify(generated)),
      async (serve) => {
        const result = await Effect.runPromise(
          generateAgent(
            { ...objectDefinition, output: titledFlashcardsGenerationOutputSchema },
            'Cells'
          ).pipe(Effect.provide(serve()))
        );

        expect(result).toStrictEqual({
          ...generated,
          content: {
            ...generated.content,
            cards: [
              { front: 'Nucleus?', back: 'Stores DNA' },
              { ...generated.content.cards[1], cardId: 7n }
            ]
          }
        });
      }
    );
  }
);

test.server.stable(
  'model adapters receive the actual agent contract and validated input',
  async ({ createAiMock, expect }) => {
    using mock = createAiMock();

    const expected = mock.next(definition, { input: 'cells', output: 'Biology' });
    const output = await Effect.runPromise(
      generateAgent(definition, 'cells').pipe(
        Effect.provide(
          agents({
            model: (tier, call) => {
              expect(call.definition).toBe(definition);
              expect(call.input).toBe('cells');

              return mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError));
            }
          })
        )
      )
    );

    expect((await expected.called).input).toBe('cells');
    expect(output).toBe('Biology');
  }
);

test.server.stable(
  'internal provider retries cannot consume the next agent invocation expectation',
  async ({ createAiMock, expect }) => {
    using mock = createAiMock();
    const services = mockAgents(mock);

    mock.failNext(definition, {
      input: 'cells',
      error: new StudyError('transient', 'Try this logical call again later')
    });
    mock.next(definition, { input: 'cells', output: 'The next logical call' });

    const failed = await Effect.runPromise(
      generateAgent(definition, 'cells', { maxRetries: 1 }).pipe(
        Effect.flip,
        Effect.provide(services)
      )
    );

    expect(failed.kind).toBe('transient');
    expect(
      await Effect.runPromise(generateAgent(definition, 'cells').pipe(Effect.provide(services)))
    ).toBe('The next logical call');
  }
);

test.server.stable(
  'material source preparation omits copied history input from durable traces',
  async ({ expect }) => {
    const { studyNotesAgent } = await import('#server/features/materials/agents/study-notes');
    const notes = { notes: [{ text: 'ATP carries energy', markers: [1] }] };
    const observations: Parameters<NonNullable<AgentsConfig['observe']>>[0][] = [];
    const observe: NonNullable<AgentsConfig['observe']> = (observation) =>
      Effect.sync(() => {
        observations.push(observation);
      });

    await peer(
      () => send(JSON.stringify(notes)),
      async (serve) => {
        const output = await Effect.runPromise(
          generateAgent(studyNotesAgent, {
            prompt: 'Request containing private history and original passages [1]'
          }).pipe(Effect.provide(serve({ observe })))
        );

        expect(output).toEqual(notes);
        expect(observations.length).toBeGreaterThan(0);

        for (const observation of observations) expect(observation.trace?.input).toBeUndefined();
      }
    );
  }
);

test.server.stable(
  'repeated agent calls keep distinct native child checkpoints when provider tool IDs repeat',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());
    const inputs: number[] = [];
    let requests = 0;
    const child = defineProcedure({
      id: 'remember',
      purpose: 'operation',
      input: Schema.Struct({ value: Schema.Number }),
      output: Schema.Number,
      execute: ({ value }) =>
        Effect.sync(() => {
          inputs.push(value);

          return value;
        })
    });
    const capability = procedureTool(child, {
      description: 'Remember a value',
      mutates: false,
      wiki: { when: 'Remember a value', examples: ['Remember one'], limits: 'One number' }
    });
    const agent = defineAgent({ ...definition, tools: { remember: capability } });
    const parent = defineProcedure({
      id: 'repeat-agent',
      purpose: 'procedure',
      input: Schema.Void,
      output: Schema.Array(Schema.String),
      execute: () =>
        Effect.gen(function* () {
          const first = yield* generateAgent(agent, 'one');
          const second = yield* generateAgent(agent, 'two');

          return [first, second];
        })
    });
    const workflow = Workflow.make('repeated-agent-tools', {
      payload: {},
      success: Schema.Array(Schema.String),
      error: failureSchema,
      idempotencyKey: () => 'one'
    });

    const executeParent = () => runProcedure(parent, undefined, { key: 'root', retry: false });

    try {
      await peer(
        () => {
          requests++;

          return requests % 2 === 0
            ? send('Remembered')
            : eventsResponse([
                ...outputItem(functionCall('remember', { value: (requests + 1) / 2 })),
                completed
              ]);
        },
        async (serve) => {
          const results = await Effect.runPromise(
            Effect.scoped(
              Effect.gen(function* () {
                const engine = yield* WorkflowEngine.WorkflowEngine;

                yield* engine.register(workflow, executeParent);
                admitTestExecution(context, workflow, 'one', {});

                return yield* engine.execute(workflow, { executionId: 'one', payload: {} });
              }).pipe(
                Effect.provide(serve({ observe: observeAgentProgress(context) })),
                Effect.provideService(Database, { store: context }),
                Effect.provideService(WorkflowConfiguration, { revision: Effect.succeed('one') }),
                Effect.provide(workflowEngineLayer(context))
              )
            )
          );

          expect(results).toEqual(['Remembered', 'Remembered']);
          expect(inputs).toEqual([1, 2]);
        }
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

for (const { transient, parallel } of [
  { transient: false, parallel: 1 },
  { transient: true, parallel: 1 },
  { transient: false, parallel: 2 }
]) {
  test.server.stable(
    `a tool-delegated child agent completes with one shared provider permit (transient ${transient}, tools ${parallel})`,
    async ({ databases, expect }) => {
      const location = await databases();
      const context = new ServerContext(await location.open());
      const admission = makeAdmission({ concurrency: 1 });
      let requests = 0;
      let childRequests = 0;
      let parentRequests = 0;
      let activeChildren = 0;
      let peakChildren = 0;
      const child = defineProcedure({
        id: 'delegate-child',
        purpose: 'response',
        input: Schema.Struct({ prompt: Schema.String }),
        output: Schema.String,
        execute: ({ prompt }) =>
          Effect.sync(() => {
            activeChildren++;
            peakChildren = Math.max(peakChildren, activeChildren);
          }).pipe(
            Effect.andThen(generateAgent(definition, prompt)),
            Effect.ensuring(
              Effect.sync(() => {
                activeChildren--;
              })
            )
          )
      });
      const parent = defineAgent({
        ...definition,
        id: 'delegate-parent',
        tools: {
          delegate: procedureTool(child, {
            description: 'Delegate to a child',
            mutates: false,
            wiki: { when: 'Delegate', examples: ['Ask a child'], limits: 'One child' }
          })
        }
      });
      const root = defineProcedure({
        id: 'delegate-root',
        purpose: 'procedure',
        input: Schema.String,
        output: Schema.String,
        execute: (input) => generateAgent(parent, input)
      });
      const executeParent = () => runProcedure(root, 'parent', { key: 'root', retry: false });
      const workflow = Workflow.make('nested-agent-admission', {
        payload: {},
        success: Schema.String,
        error: failureSchema,
        idempotencyKey: () => 'one'
      });

      try {
        await peer(
          (_, body) => {
            requests++;

            if (body.includes('function_call_output')) return send('Parent answer');

            if (!JSON.stringify(JSON.parse(body)).includes('"parent"')) {
              childRequests++;

              return transient && childRequests === 1
                ? new Response('unavailable', { status: 503 })
                : send('Child answer');
            }

            parentRequests++;

            return eventsResponse([
              ...Array.from({ length: parallel }, (_, index) =>
                outputItem(
                  functionCall(
                    'delegate',
                    { prompt: `child-${index}` },
                    `delegate-call-${parentRequests}-${index}`,
                    `item-${index}`
                  ),
                  index
                )
              ).flat(),
              completed
            ]);
          },
          async (serve) => {
            const result = await Effect.runPromise(
              Effect.scoped(
                Effect.gen(function* () {
                  const engine = yield* WorkflowEngine.WorkflowEngine;

                  yield* engine.register(workflow, executeParent);
                  admitTestExecution(context, workflow, 'one', {});

                  const first = yield* engine.execute(workflow, {
                    executionId: 'one',
                    payload: {}
                  });
                  const count = requests;

                  expect(yield* engine.execute(workflow, { executionId: 'one', payload: {} })).toBe(
                    first
                  );
                  expect(requests).toBe(count);

                  return first;
                }).pipe(
                  Effect.timeout('5 seconds'),
                  Effect.updateService(Agents, (agents) => ({ ...agents, admission })),
                  Effect.provide(serve({ observe: observeAgentProgress(context) })),
                  Effect.provideService(Database, { store: context }),
                  Effect.provideService(WorkflowConfiguration, { revision: Effect.succeed('one') }),
                  Effect.provide(workflowEngineLayer(context))
                )
              )
            );

            expect(result).toBe('Parent answer');
            expect(childRequests).toBe(transient ? 2 : parallel);
            expect(peakChildren).toBe(1);
            expect(activeChildren).toBe(0);
            expect(requests).toBe(transient ? 5 : parallel + 2);
            const childAttempts = context.db.orm
              .select()
              .from(workflow_agent_progress)
              .all()
              .filter((row) => row.agent_id === 'delegate-child')
              .map((row) => row.attempt);

            expect(childAttempts).toEqual(
              transient ? [1n, 2n] : Array.from({ length: parallel }, () => 1n)
            );

            if (transient) expect(parentRequests).toBe(2);
          }
        );
      } finally {
        context.close();
        await location.cleanup();
      }
    }
  );
}

for (const [status, kind] of [
  [402, 'config'],
  [404, 'model_unavailable'],
  [405, 'unsupported']
] as const) {
  test.server.stable(
    `preserves native provider HTTP ${status} classification`,
    async ({ expect }) => {
      const model = deepseek.createModel({
        apiKey: 'test',
        modelId: 'test',
        fetch: async () => new Response(null, { status })
      });
      const error = await Effect.runPromise(
        Effect.flip(generateAgent(definition, 'question')).pipe(Effect.provide(fixedModel(model)))
      );

      expect(error.kind).toBe(kind);
    }
  );
}

for (const phase of ['prompt', 'schema'] as const) {
  test.server.stable(
    `synchronous ${phase} builder failures stay typed and sanitize private details`,
    async ({ expect }) => {
      let requests = 0;
      const model = deepseek.createModel({
        apiKey: 'test',
        modelId: 'test',
        fetch: async () => {
          requests++;

          return new Response(null, { status: 400 });
        }
      });

      if (phase === 'schema')
        Object.assign(model, {
          withOutputSchema: () => {
            throw new Error('private schema details');
          }
        });

      const target = {
        ...definition,
        mode: 'object' as const,
        output: Schema.Struct({ answer: Schema.String }),
        prompt: (input: string) => {
          if (phase === 'prompt') throw new Error('private prompt details');

          return input;
        }
      };
      const error = await Effect.runPromise(
        Effect.flip(generateAgent(target, 'question', { maxRetries: 0 })).pipe(
          Effect.provide(fixedModel(model))
        )
      );

      expect(error).toBeInstanceOf(StudyError);
      expect(error.kind).toBe('transient');
      expect(error.message).toBe('Agent request failed');
      expect(requests).toBe(0);
    }
  );
}

test.server.stable(
  'agent runner awaits preflight before one provider request and stops when it rejects',
  async ({ expect }) => {
    const steps: string[] = [];
    const reply = asyncOperation(
      { runner: agentRunner() },
      async ({ runner }, input: string, admitted: boolean) =>
        runner.generate(definition, input, {
          maxRetries: 0,
          preflight: async () => {
            steps.push(`preflight:${input}`);

            if (!admitted) throw new StudyError('cancelled', 'Ownership lost');
          }
        })
    );

    await peer(
      () => {
        steps.push('request');

        return send('Cells divide');
      },
      async (serve) => {
        const generate = (input: string, admitted: boolean) =>
          Effect.runPromise(
            Effect.result(reply(input, admitted)).pipe(
              Effect.provide(serve()),
              Effect.provideService(Database, { store: {} as Database['Service']['store'] })
            )
          );

        const admitted = await generate('cells', true);
        const rejected = await generate('atoms', false);

        expect(Result.isSuccess(admitted) && admitted.success).toBe('Cells divide');
        expect(Result.isFailure(rejected) && rejected.failure.kind).toBe('cancelled');
        const request = steps.indexOf('request');

        // Every check before the one request admitted it; the rejected call never reached the peer.
        expect(request).toBeGreaterThan(0);
        expect(steps.slice(0, request).every((step) => step === 'preflight:cells')).toBe(true);
        expect(steps.slice(request)).toEqual(['request', 'preflight:atoms']);
      }
    );
  }
);
