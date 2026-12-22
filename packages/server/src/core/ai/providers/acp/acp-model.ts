import { client, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk/unstable';
import type {
  ClientConnection,
  InitializeResponse,
  PromptResponse,
  SessionUpdate
} from '@agentclientprotocol/sdk/unstable';
import type { LanguageModel } from 'ai';

import { StudyError } from '#api/errors';

import { AcpTurn, agentFailure, resultTool, unknownUsage } from './acp-turn.ts';
import type { FinishReason, StreamPart } from './acp-turn.ts';
import { promptBlocks, systemText, toolAnswers } from './acp-prompt.ts';
import type { CallOptions } from './acp-prompt.ts';
import type { AcpAgentDefinition, AgentHost, AgentProcess, ToolEndpoint } from './agent-host.ts';
import { serveToolRequest } from './tool-server.ts';

type ModelV4 = Extract<LanguageModel, { readonly specificationVersion: 'v4' }>;

type StreamResult = Awaited<ReturnType<ModelV4['doStream']>>;

type GenerateResult = Awaited<ReturnType<ModelV4['doGenerate']>>;

interface Connection {
  readonly process: AgentProcess;
  readonly protocol: ClientConnection;
  readonly agent: InitializeResponse;
  readonly endpoint: ToolEndpoint;
}

const serverName = 'study';

const finishReasons: Record<PromptResponse['stopReason'], FinishReason> = {
  end_turn: 'stop',
  max_tokens: 'length',
  max_turn_requests: 'other',
  refusal: 'content-filter',
  cancelled: 'other'
};

/** An agent that ignores a cancellation costs its usage figures, not the answer. */
const cancelLimitMs = 5000;

const submitInstructions = `Return the final answer only by calling the ${resultTool} tool. Do not write the answer as text.`;

function modelUsage(usage: PromptResponse['usage']): ReturnType<typeof unknownUsage> {
  if (!usage) return unknownUsage();

  const cacheRead = usage.cachedReadTokens ?? 0;
  const cacheWrite = usage.cachedWriteTokens ?? 0;

  return {
    inputTokens: {
      total: usage.inputTokens + cacheRead + cacheWrite,
      noCache: usage.inputTokens,
      cacheRead,
      cacheWrite
    },
    outputTokens: {
      total: usage.outputTokens,
      text: undefined,
      reasoning: usage.thoughtTokens ?? undefined
    }
  };
}

function record(turn: AcpTurn, update: SessionUpdate): void {
  if (
    (update.sessionUpdate !== 'agent_message_chunk' &&
      update.sessionUpdate !== 'agent_thought_chunk') ||
    update.content.type !== 'text'
  )
    return;

  turn.push({
    type: update.sessionUpdate === 'agent_message_chunk' ? 'text' : 'reasoning',
    delta: update.content.text
  });
}

/**
 * An agent the user installed and signed in to, answering as a language model. Study never sees the
 * agent's credentials. The agent gets no files, no terminal and no tools other than the caller's.
 */
export class AcpLanguageModel implements ModelV4 {
  readonly specificationVersion = 'v4';
  readonly provider = 'acp';
  readonly supportedUrls = {};
  readonly modelId: string;
  private connecting?: Promise<Connection>;
  /** Turns by the secret their tool requests carry. */
  private readonly turns = new Map<string, AcpTurn>();
  private readonly sessions = new Map<string, AcpTurn>();

  constructor(
    private readonly definition: AcpAgentDefinition,
    private readonly host: AgentHost
  ) {
    this.modelId = definition.id;
  }

  async doStream(options: CallOptions): Promise<StreamResult> {
    options.abortSignal?.throwIfAborted();

    const turn = await this.resume(options);
    const steps = turn.step();

    turn.watch(options.abortSignal);

    return {
      stream: new ReadableStream<StreamPart>({
        async pull(controller) {
          const { done, value } = await steps.next();

          if (done) controller.close();
          else controller.enqueue(value);
        },
        cancel: (reason) => turn.stop(reason)
      })
    };
  }

  async doGenerate(options: CallOptions): Promise<GenerateResult> {
    const { stream } = await this.doStream(options);
    const content: GenerateResult['content'] = [];
    let text = '';

    for await (const part of stream.values()) {
      if (part.type === 'error') throw part.error;

      if (part.type === 'text-delta') text += part.delta;

      if (part.type === 'tool-call') content.push(part);

      if (part.type === 'finish')
        return {
          content: text ? [{ type: 'text', text }, ...content] : content,
          finishReason: part.finishReason,
          usage: part.usage,
          warnings: []
        };
    }

    throw new StudyError('transient', 'The agent response did not complete');
  }

  /** Stops the agent process and every turn it was working on. */
  async close(): Promise<void> {
    const connection = await this.connecting?.catch(() => undefined);

    this.connecting = undefined;
    this.drop(new StudyError('cancelled', 'The agent was stopped'));
    connection?.protocol.close();
    await Promise.all([connection?.endpoint.close(), connection?.process.close()]);
  }

  /** The turn waiting for the tool results in `options`, or a new one. */
  private async resume(options: CallOptions): Promise<AcpTurn> {
    const answers = toolAnswers(options.prompt);

    if (answers.size === 0) return this.start(options);

    const turn = [...this.turns.values()].find((candidate) =>
      [...answers.keys()].some((id) => candidate.waitsFor(id))
    );

    if (!turn) throw new StudyError('transient', 'The agent is no longer waiting for this tool');

    for (const [id, answer] of answers) turn.answer(id, answer);

    return turn;
  }

  private async start(options: CallOptions): Promise<AcpTurn> {
    const connection = await this.connect();
    const schema =
      options.responseFormat?.type === 'json' ? options.responseFormat.schema : undefined;
    const secret = crypto.randomUUID();
    const system = [systemText(options.prompt), ...(schema ? [submitInstructions] : [])].join(
      '\n\n'
    );
    const replacesSystem = connection.agent.agentCapabilities?.sessionCapabilities?.systemPrompt;
    const prompt = promptBlocks(options.prompt);
    const { agent } = connection.protocol;
    const ended = Promise.withResolvers<void>();
    let sessionId = '';
    const turn = new AcpTurn(
      (options.tools ?? []).flatMap((tool) =>
        tool.type === 'function'
          ? [{ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }]
          : []
      ),
      schema,
      async () => {
        await agent.notify('session/cancel', { sessionId });
        await Promise.race([
          ended.promise,
          new Promise((resolve) => setTimeout(resolve, cancelLimitMs))
        ]);
      }
    );

    this.turns.set(secret, turn);

    try {
      ({ sessionId } = await agent.request(
        'session/new',
        {
          cwd: connection.process.directory,
          mcpServers:
            turn.tools.length === 0
              ? []
              : [
                  {
                    type: 'http',
                    name: serverName,
                    url: connection.endpoint.url,
                    headers: [{ name: 'Authorization', value: `Bearer ${secret}` }]
                  }
                ],
          ...(replacesSystem
            ? { systemPrompt: { mode: 'override', content: [{ type: 'text', text: system }] } }
            : {}),
          _meta: { ...this.definition.sessionMeta }
        },
        { cancellationSignal: options.abortSignal }
      ));
    } catch (error) {
      this.turns.delete(secret);

      throw agentFailure(error);
    }

    this.sessions.set(sessionId, turn);

    void agent
      .request('session/prompt', {
        sessionId,
        prompt: replacesSystem ? prompt : [{ type: 'text', text: system }, ...prompt]
      })
      .then(
        ({ stopReason, usage }) => {
          turn.usage = modelUsage(usage);
          turn.push({ type: 'end', reason: finishReasons[stopReason], raw: stopReason });
        },
        (error) => turn.abandon(agentFailure(error))
      )
      .finally(() => {
        turn.settle();
        this.turns.delete(secret);
        this.sessions.delete(sessionId);
        ended.resolve();

        if (connection.agent.agentCapabilities?.sessionCapabilities?.close)
          void agent.request('session/close', { sessionId }).catch(() => {});
      });

    return turn;
  }

  private connect(): Promise<Connection> {
    this.connecting ??= this.open().catch((error) => {
      this.connecting = undefined;

      throw agentFailure(error);
    });

    return this.connecting;
  }

  private async open(): Promise<Connection> {
    const process = await this.host.launch(this.definition).catch((cause: unknown) => {
      throw new StudyError('model_unavailable', 'The agent could not be started', { cause });
    });
    let endpoint: ToolEndpoint | undefined;

    try {
      endpoint = await this.host.serveTools((request) => this.serve(request));

      const protocol = client({ name: serverName })
        .onNotification('session/update', ({ params }) => {
          const turn = this.sessions.get(params.sessionId);

          if (turn) record(turn, params.update);
        })
        .onRequest('session/request_permission', ({ params }) => {
          const allow = params.options.find((option) => option.kind === 'allow_once');

          // Only the caller's tools are offered; anything else an agent asks for is refused.
          return allow && isStudyTool(params.toolCall)
            ? { outcome: { outcome: 'selected', optionId: allow.optionId } }
            : { outcome: { outcome: 'cancelled' } };
        })
        .connect(ndJsonStream(process.input, process.output));

      void protocol.closed.finally(() => {
        this.connecting = undefined;
        this.drop(new StudyError('transient', 'The agent process ended'));
        void endpoint?.close();
        void process.close();
      });

      const agent = await protocol.agent.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: serverName, version: '1' }
      });

      if (!agent.agentCapabilities?.mcpCapabilities?.http)
        throw new StudyError('unsupported', 'The agent cannot reach tools over HTTP');

      return { process, protocol, agent, endpoint };
    } catch (error) {
      await Promise.all([endpoint?.close(), process.close()]);

      throw error;
    }
  }

  private async serve(request: Request): Promise<Response> {
    const secret = request.headers.get('authorization')?.replace(/^Bearer /u, '');
    const turn = secret && this.turns.get(secret);

    return turn ? serveToolRequest(request, turn) : new Response(null, { status: 401 });
  }

  private drop(error: StudyError): void {
    for (const turn of this.turns.values()) turn.abandon(error);

    this.turns.clear();
    this.sessions.clear();
  }
}

function isStudyTool(call: { readonly title?: string | null }): boolean {
  return call.title?.includes(`mcp__${serverName}__`) ?? false;
}
