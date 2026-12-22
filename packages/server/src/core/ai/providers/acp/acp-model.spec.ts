import { agent, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk/unstable';
import type {
  ClientContext,
  McpServer,
  NewSessionRequest,
  PromptRequest,
  PromptResponse,
  RequestPermissionResponse
} from '@agentclientprotocol/sdk/unstable';
import { expect, test } from 'vite-plus/test';

import { AcpLanguageModel } from './acp-model.ts';
import type { CallOptions } from './acp-prompt.ts';
import { AgentHost } from './agent-host.ts';
import type { AgentProcess, ToolEndpoint } from './agent-host.ts';

interface Turn {
  readonly session: NewSessionRequest;
  readonly prompt: PromptRequest;
  readonly cancelled: Promise<void>;
  say(text: string): Promise<void>;
  callTool(name: string, input: unknown): Promise<{ text: string; isError: boolean }>;
  askPermission(title: string): Promise<RequestPermissionResponse>;
}

type Script = (turn: Turn) => Promise<PromptResponse>;

/** Runs a scripted agent in memory, over the same byte streams and tool requests a process uses. */
class ScriptedHost extends AgentHost {
  running = 0;
  endpoints = 0;
  exit = () => {};
  private tools?: (request: Request) => Promise<Response>;

  constructor(private readonly script: Script) {
    super();
  }

  async launch(): Promise<AgentProcess> {
    const toAgent = new TransformStream<Uint8Array, Uint8Array>();
    const toClient = new TransformStream<Uint8Array, Uint8Array>();
    const sessions = new Map<string, { request: NewSessionRequest; cancel: () => void }>();
    const cancelled = new Map<string, Promise<void>>();
    const connection = agent()
      .onRequest('initialize', () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: { mcpCapabilities: { http: true, sse: false } }
      }))
      .onRequest('session/new', ({ params }) => {
        const sessionId = crypto.randomUUID();
        const { promise, resolve } = Promise.withResolvers<void>();

        sessions.set(sessionId, { request: params, cancel: resolve });
        cancelled.set(sessionId, promise);

        return { sessionId };
      })
      .onNotification('session/cancel', ({ params }) => sessions.get(params.sessionId)?.cancel())
      .onRequest('session/prompt', ({ params, client }) => {
        const session = sessions.get(params.sessionId)!;

        return this.script(
          this.turn(session.request, params, cancelled.get(params.sessionId)!, client)
        );
      })
      .connect(ndJsonStream(toClient.writable, toAgent.readable));

    this.running += 1;
    this.exit = () => connection.close();

    return {
      input: toAgent.writable,
      output: toClient.readable,
      directory: '/empty',
      close: async () => {
        this.running = 0;
        connection.close();
      }
    };
  }

  async serveTools(handle: (request: Request) => Promise<Response>): Promise<ToolEndpoint> {
    this.tools = handle;
    this.endpoints += 1;

    return {
      url: 'http://tools.test/',
      close: async () => {
        this.endpoints = 0;
      }
    };
  }

  request(server: McpServer | undefined, method: string, params: unknown, secret?: string) {
    const headers = server && 'headers' in server ? server.headers : [];

    return this.tools!(
      new Request('http://tools.test/', {
        method: 'POST',
        headers: secret
          ? { authorization: `Bearer ${secret}` }
          : headers.map(({ name, value }): [string, string] => [name, value]),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
      })
    );
  }

  private turn(
    session: NewSessionRequest,
    prompt: PromptRequest,
    cancelled: Promise<void>,
    client: ClientContext
  ): Turn {
    const { sessionId } = prompt;

    return {
      session,
      prompt,
      cancelled,
      say: (text) =>
        client.notify('session/update', {
          sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
        }),
      callTool: async (name, input) => {
        const response = await this.request(session.mcpServers[0], 'tools/call', {
          name,
          arguments: input
        });
        const { result } = (await response.json()) as {
          result: { content: { text: string }[]; isError: boolean };
        };

        return { text: result.content[0]!.text, isError: result.isError };
      },
      askPermission: (title) =>
        client.request('session/request_permission', {
          sessionId,
          toolCall: { toolCallId: 'call', title },
          options: [
            { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
            { optionId: 'no', name: 'Reject', kind: 'reject_once' }
          ]
        })
    };
  }
}

const end: PromptResponse = { stopReason: 'end_turn' };

const user = (text: string): CallOptions['prompt'][number] => ({
  role: 'user',
  content: [{ type: 'text', text }]
});

const search = {
  type: 'function',
  name: 'sources',
  description: 'Search passages',
  inputSchema: { type: 'object', properties: { query: { type: 'string' } } }
} as const;

const json = { type: 'json', schema: { type: 'object' } } as const;

function open(script: Script) {
  const host = new ScriptedHost(script);
  const model = new AcpLanguageModel({ id: 'scripted', command: ['scripted'] }, host);

  return { host, model, [Symbol.asyncDispose]: () => model.close() };
}

const called = (result: Awaited<ReturnType<AcpLanguageModel['doGenerate']>>) =>
  result.content.flatMap((part) => (part.type === 'tool-call' ? [part] : []));

const results = (answers: { toolCallId: string; value: string }[]): CallOptions['prompt'] => [
  user('question'),
  {
    role: 'tool',
    content: answers.map(({ toolCallId, value }) => ({
      type: 'tool-result',
      toolCallId,
      toolName: 'sources',
      output: { type: 'text', value }
    }))
  }
];

test('answers with the text, instructions and token counts of one prompt', async () => {
  let sent: PromptRequest['prompt'] = [];
  await using run = open(async (turn) => {
    sent = turn.prompt.prompt;
    await turn.say('one');
    await turn.say(' two');

    return {
      ...end,
      usage: { totalTokens: 18, inputTokens: 3, outputTokens: 5, cachedReadTokens: 10 }
    };
  });
  const result = await run.model.doGenerate({
    prompt: [{ role: 'system', content: 'Be brief' }, user('count')]
  });

  expect(result.content).toEqual([{ type: 'text', text: 'one two' }]);
  expect(result.finishReason.unified).toBe('stop');
  expect(result.usage).toMatchObject({
    inputTokens: { total: 13, noCache: 3, cacheRead: 10 },
    outputTokens: { total: 5 }
  });
  expect(sent.map((block) => block.type === 'text' && block.text)).toEqual(['Be brief', 'count']);
});

test('ends a step at each tool call and continues the same turn with its result', async () => {
  let prompts = 0;
  await using run = open(async (turn) => {
    prompts += 1;

    const answers = await Promise.all([
      turn.callTool('sources', { query: 'a' }),
      turn.callTool('sources', { query: 'b' })
    ]);
    const last = await turn.callTool('sources', { query: 'c' });

    await turn.say([...answers, last].map(({ text }) => text).join());

    return end;
  });
  const first = await run.model.doGenerate({ prompt: [user('question')], tools: [search] });

  expect(first.finishReason.unified).toBe('tool-calls');
  expect(called(first).map(({ input }) => input)).toEqual(['{"query":"a"}', '{"query":"b"}']);

  const second = await run.model.doGenerate({
    prompt: results(
      called(first).map(({ toolCallId }, index) => ({ toolCallId, value: `answer ${index}` }))
    ),
    tools: [search]
  });

  expect(called(second)).toMatchObject([{ input: '{"query":"c"}' }]);

  const third = await run.model.doGenerate({
    prompt: results([{ toolCallId: called(second)[0]!.toolCallId, value: 'answer 2' }]),
    tools: [search]
  });

  expect(third.content).toEqual([{ type: 'text', text: 'answer 0,answer 1,answer 2' }]);
  expect(prompts).toBe(1);
});

test('returns a submitted result as JSON and stops the agent', async () => {
  await using run = open(async (turn) => {
    await turn.say('Let me think.');
    await turn.callTool('submit_result', { cards: [1] });
    await turn.cancelled;

    return { stopReason: 'cancelled' };
  });
  const result = await run.model.doGenerate({ prompt: [user('cards')], responseFormat: json });

  expect(result.content).toEqual([{ type: 'text', text: '{"cards":[1]}' }]);
  expect(result.finishReason.unified).toBe('stop');
});

test('falls back to the JSON an agent wrote instead of submitting it', async () => {
  await using run = open(async (turn) => {
    await turn.say('Here it is:\n```json\n{"cards":[1]}\n```');

    return end;
  });
  const result = await run.model.doGenerate({ prompt: [user('cards')], responseFormat: json });

  expect(result.content).toEqual([{ type: 'text', text: '{"cards":[1]}' }]);
});

test("permits the caller's tools and refuses everything else", async () => {
  await using run = open(async (turn) => {
    const own = await turn.askPermission('mcp__study__sources');
    const other = await turn.askPermission('rm -rf /');

    await turn.say(`${own.outcome.outcome} ${other.outcome.outcome}`);

    return end;
  });
  const result = await run.model.doGenerate({ prompt: [user('go')] });

  expect(result.content).toEqual([{ type: 'text', text: 'selected cancelled' }]);
});

test('serves tools only to the turn that owns them', async () => {
  await using run = open(async (turn) => {
    const offered = await run.host.request(turn.session.mcpServers[0], 'tools/list', {});
    const stranger = await run.host.request(undefined, 'tools/list', {}, 'guess');
    const { result } = (await offered.json()) as { result: { tools: { name: string }[] } };

    await turn.say(`${result.tools.map(({ name }) => name).join()} ${stranger.status}`);

    return end;
  });
  const result = await run.model.doGenerate({ prompt: [user('go')], tools: [search] });

  expect(result.content).toEqual([{ type: 'text', text: 'sources 401' }]);
});

test('aborting while a tool runs releases the agent and cancels its turn', async () => {
  const released = Promise.withResolvers<{ isError: boolean }>();
  const cancelled = Promise.withResolvers<void>();
  await using run = open(async (turn) => {
    released.resolve(await turn.callTool('sources', { query: 'a' }));
    await turn.cancelled;
    cancelled.resolve();

    return { stopReason: 'cancelled' };
  });
  const stop = new AbortController();

  await run.model.doGenerate({
    prompt: [user('question')],
    tools: [search],
    abortSignal: stop.signal
  });
  stop.abort(new Error('stopped'));

  expect(await released.promise).toMatchObject({ isError: true });
  await cancelled.promise;
});

test('aborting while the agent works rejects the call with the reason', async () => {
  const stop = new AbortController();
  await using run = open(async (turn) => {
    stop.abort(new Error('stopped'));
    await turn.cancelled;

    return { stopReason: 'cancelled' };
  });

  await expect(
    run.model.doGenerate({ prompt: [user('question')], abortSignal: stop.signal })
  ).rejects.toThrow('stopped');
});

test('fails the call when the agent exits, and starts it again for the next one', async () => {
  let exits = 1;
  await using run = open(async (turn) => {
    if (exits-- > 0) {
      run.host.exit();
      await turn.cancelled;
    }

    await turn.say('back');

    return end;
  });

  await expect(run.model.doGenerate({ prompt: [user('go')] })).rejects.toMatchObject({
    kind: 'transient'
  });

  const result = await run.model.doGenerate({ prompt: [user('go')] });

  expect(result.content).toEqual([{ type: 'text', text: 'back' }]);
});

test('stops the process and the tool endpoint on close', async () => {
  const run = open(async () => end);

  await run.model.doGenerate({ prompt: [user('go')] });
  expect([run.host.running, run.host.endpoints]).toEqual([1, 1]);

  await run.model.close();
  expect([run.host.running, run.host.endpoints]).toEqual([0, 0]);
});
