import type { LanguageModel } from 'ai';

import { StudyError } from '#api/errors';

import type { OfferedTool, ToolAnswer, ToolSource } from './tool-server.ts';

type ModelV4 = Extract<LanguageModel, { readonly specificationVersion: 'v4' }>;

type StreamResult = Awaited<ReturnType<ModelV4['doStream']>>;

export type StreamPart = StreamResult['stream'] extends ReadableStream<infer P> ? P : never;

type FinishPart = Extract<StreamPart, { type: 'finish' }>;

export type FinishReason = FinishPart['finishReason']['unified'];

/** Offered only when the caller asked for JSON; its arguments are the answer. */
export const resultTool = 'submit_result';

/**
 * How long to wait for further calls after one arrives. An agent sends the calls of one reply as
 * separate requests; a late one is still answered, in the next step.
 */
const batchWindowMs = 50;

/** Nothing tells a model that its caller gave up between steps, for example at the step limit. */
const suspensionLimitMs = 10 * 60_000;

type TurnEvent =
  | { readonly type: 'text' | 'reasoning'; readonly delta: string }
  | { readonly type: 'tool'; readonly id: string; readonly name: string; readonly input: unknown }
  | { readonly type: 'result'; readonly input: unknown }
  | { readonly type: 'end'; readonly reason: FinishReason; readonly raw?: string }
  | { readonly type: 'error'; readonly error: unknown };

export const unknownUsage = (): FinishPart['usage'] => ({
  inputTokens: {
    total: undefined,
    noCache: undefined,
    cacheRead: undefined,
    cacheWrite: undefined
  },
  outputTokens: { total: undefined, text: undefined, reasoning: undefined }
});

/** The JSON in a reply from an agent that wrote its answer instead of submitting it. */
function writtenJson(text: string): string {
  const fenced = /```(?:json)?\s*\n([\s\S]*?)\n```/u.exec(text);

  return (fenced?.[1] ?? text).trim();
}

/** Gives consecutive deltas of one kind a single stream part identity. */
class TextParts {
  private open?: { readonly type: 'text' | 'reasoning'; readonly id: string };

  *write(type: 'text' | 'reasoning', delta: string): Generator<StreamPart> {
    if (this.open?.type !== type) {
      yield* this.end();
      this.open = { type, id: crypto.randomUUID() };
      yield { type: `${type}-start`, id: this.open.id };
    }

    yield { type: `${type}-delta`, id: this.open.id, delta };
  }

  *end(): Generator<StreamPart> {
    if (this.open) yield { type: `${this.open.type}-end`, id: this.open.id };

    this.open = undefined;
  }
}

/**
 * One prompt an agent is working on. The agent runs its own tool loop while Study's callers expect
 * to run theirs, so a tool call ends the current step and holds the agent's request open until the
 * next step brings the result.
 */
export class AcpTurn implements ToolSource {
  readonly tools: readonly OfferedTool[];
  usage = unknownUsage();
  private readonly events: TurnEvent[] = [];
  private readonly calls = new Map<string, (answer: ToolAnswer) => void>();
  private wake = Promise.withResolvers<void>();
  private written = '';
  private suspended?: ReturnType<typeof setTimeout>;
  private unwatch = () => {};

  constructor(
    tools: readonly OfferedTool[],
    private readonly schema: unknown,
    /** Tells the agent to stop, and resolves once its final usage is known. */
    private readonly cancel: () => Promise<void>
  ) {
    this.tools = schema
      ? [
          ...tools,
          {
            name: resultTool,
            description: 'Submit the final answer. Call it exactly once, when the answer is ready.',
            inputSchema: schema
          }
        ]
      : tools;
  }

  push(event: TurnEvent): void {
    this.events.push(event);
    this.wake.resolve();
  }

  async call(name: string, input: unknown): Promise<ToolAnswer> {
    if (this.schema && name === resultTool) {
      this.push({ type: 'result', input });

      return { text: 'Received. Stop here.', isError: false };
    }

    if (!this.tools.some((tool) => tool.name === name))
      return { text: `Unknown tool ${name}`, isError: true };

    const id = crypto.randomUUID();
    const answer = Promise.withResolvers<ToolAnswer>();

    this.calls.set(id, answer.resolve);
    this.push({ type: 'tool', id, name, input });

    return answer.promise;
  }

  waitsFor(id: string): boolean {
    return this.calls.has(id);
  }

  answer(id: string, answer: ToolAnswer): void {
    this.calls.get(id)?.(answer);
    this.calls.delete(id);
  }

  /** Follows the signal of the latest call; each step of a run may bring its own. */
  watch(signal: AbortSignal | undefined): void {
    this.unwatch();

    if (!signal) return;

    const stop = () => this.stop(signal.reason);

    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });

    this.unwatch = () => signal.removeEventListener('abort', stop);
  }

  /** Ends the turn early, on both sides. */
  stop(error: unknown): void {
    this.abandon(error);
    void this.cancel().catch(() => {});
  }

  /** Releases what the turn holds once the agent is done with it. */
  settle(): void {
    clearTimeout(this.suspended);
    this.unwatch();
  }

  /** Releases every request the agent still holds open. */
  abandon(error: unknown): void {
    for (const id of [...this.calls.keys()])
      this.answer(id, { text: 'The run was stopped', isError: true });

    this.push({ type: 'error', error });
  }

  /** The parts of one model step: up to the next tool call, or to the end of the answer. */
  async *step(): AsyncGenerator<StreamPart> {
    const text = new TextParts();

    clearTimeout(this.suspended);
    yield { type: 'stream-start', warnings: [] };

    for (;;) {
      const event = await this.next();

      switch (event.type) {
        case 'text':
          // Commentary around a JSON answer would corrupt it; keep it only as a fallback.
          if (this.schema) this.written += event.delta;
          else yield* text.write('text', event.delta);

          break;

        case 'reasoning':
          yield* text.write('reasoning', event.delta);
          break;

        case 'tool':
          yield* text.end();
          yield* this.toolCalls(event);
          this.written = '';
          this.suspended = setTimeout(
            () => this.stop(new StudyError('transient', 'The tool result never came')),
            suspensionLimitMs
          );
          yield finished('tool-calls', unknownUsage());

          return;

        case 'result':
          yield* text.write('text', JSON.stringify(event.input));
          yield* text.end();
          await this.cancel();
          yield finished('stop', this.usage);

          return;

        case 'end':
          if (this.schema) yield* text.write('text', writtenJson(this.written));

          yield* text.end();
          yield finished(event.reason, this.usage, event.raw);

          return;

        case 'error':
          yield { type: 'error', error: event.error };

          return;
      }
    }
  }

  private async *toolCalls(
    first: Extract<TurnEvent, { type: 'tool' }>
  ): AsyncGenerator<StreamPart> {
    yield toolCall(first);
    await new Promise((resolve) => setTimeout(resolve, batchWindowMs));

    while (this.events[0]?.type === 'tool') {
      const next = this.events.shift();

      if (next?.type === 'tool') yield toolCall(next);
    }
  }

  private async next(): Promise<TurnEvent> {
    for (;;) {
      const event = this.events.shift();

      if (event) return event;

      this.wake = Promise.withResolvers();
      await this.wake.promise;
    }
  }
}

function toolCall({ id, name, input }: Extract<TurnEvent, { type: 'tool' }>): StreamPart {
  return { type: 'tool-call', toolCallId: id, toolName: name, input: JSON.stringify(input) };
}

function finished(unified: FinishReason, usage: FinishPart['usage'], raw?: string): StreamPart {
  return { type: 'finish', finishReason: { unified, raw }, usage };
}

/** Names the failure of an agent process or its protocol. */
export function agentFailure(cause: unknown): StudyError {
  if (cause instanceof StudyError) return cause;

  // ACP reserves this code for an agent that has no usable sign-in.
  return (cause as { code?: unknown } | null)?.code === -32000
    ? new StudyError('auth', 'The agent is not signed in', { cause })
    : new StudyError('transient', 'The agent request failed', { cause });
}
