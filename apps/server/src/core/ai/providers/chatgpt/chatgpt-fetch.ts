import { StudyError } from '@study/contracts';
import type { ErrorKind } from '@study/contracts';
import { z } from 'zod';

import { boundedStream, readBounded } from './bounded-read.ts';

export const chatGptApiUrl = 'https://api.openai.com/v1';

const maxResponseBytes = 32 * 1024 * 1024;

const maxErrorBytes = 64 * 1024;

const streamEvent = z.looseObject({ type: z.unknown(), response: z.unknown() });

const requestBody = z.record(z.string(), z.unknown());

/** The access-token side of a signed-in ChatGPT session. */
export interface ChatGptAccess {
  token(signal?: AbortSignal): Promise<string>;
  refused(token: string): void;
}

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class ChatGptRequestError extends StudyError {
  constructor(kind: ErrorKind) {
    super(kind, `ChatGPT request failed (${kind})`);
    this.name = 'ChatGptRequestError';
  }
}

/** Subscription-sharing failures name their cause in `error.code`; any other body is ignored. */
export function requestFailureKind(code: string | undefined, status: number): ErrorKind {
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) return 'rate_limited';

  if (code === 'subscription_sharing_unsupported_capability') return 'unsupported';

  if (
    status === 401 ||
    status === 403 ||
    code === 'subscription_sharing_invalid_user' ||
    code === 'subscription_sharing_user_not_eligible'
  )
    return 'auth';

  return 'transient';
}

function systemText(content: unknown): string[] {
  if (typeof content === 'string') return [content];

  if (!Array.isArray(content)) return [];

  return content.flatMap((part: unknown) =>
    part && typeof part === 'object' && 'text' in part && typeof part.text === 'string'
      ? [part.text]
      : []
  );
}

/** Applies the plan's request rules: no storage, no sampling limits, instructions instead of system turns. */
export function rewriteResponsesBody(body: Record<string, unknown>): Record<string, unknown> {
  const system: string[] = [];
  const input = Array.isArray(body.input)
    ? body.input.filter((item: unknown) => {
        if (
          item &&
          typeof item === 'object' &&
          'role' in item &&
          (item.role === 'system' || item.role === 'developer')
        ) {
          system.push(...systemText('content' in item ? item.content : undefined));

          return false;
        }

        return true;
      })
    : body.input;
  const text = body.text as { format?: Record<string, unknown> } | undefined;
  const format =
    text?.format?.type === 'json_schema'
      ? { ...text.format, name: 'response', strict: true, description: undefined }
      : text?.format;
  const instructions = [body.instructions, ...system]
    .filter((part) => typeof part === 'string' && part)
    .join('\n\n');
  const rewritten: Record<string, unknown> = {
    ...body,
    input,
    instructions,
    store: false,
    ...(text ? { text: { ...text, format } } : {})
  };

  delete rewritten.temperature;
  delete rewritten.top_p;
  delete rewritten.max_output_tokens;

  return rewritten;
}

export function waitForToken(access: ChatGptAccess, signal?: AbortSignal | null): Promise<string> {
  if (!signal) return access.token();

  signal.throwIfAborted();

  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);

    signal.addEventListener('abort', abort, { once: true });
    access
      .token(signal)
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));

    if (signal.aborted) abort();
  });
}

const incomplete = () => new StudyError('transient', 'ChatGPT response incomplete or failed');

/** Requires a successful terminal event; an `error` event or a missing completion fails the stream. */
export function responsesFence(): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  let completed = false;

  const emit = (block: string, controller: TransformStreamDefaultController<Uint8Array>) => {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');

    if (!data) return;

    let event: z.output<typeof streamEvent>;

    try {
      event = streamEvent.parse(JSON.parse(data));
    } catch {
      controller.enqueue(encoder.encode(`data: ${data}\n\n`));

      return;
    }

    if (event.type === 'error') throw incomplete();

    if (event.type === 'response.failed' && event.response && typeof event.response === 'object')
      event = { ...event, response: { ...event.response, error: undefined } };

    if (event.type === 'response.completed') completed = true;

    controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
  };

  return new TransformStream({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true }).replaceAll('\r\n', '\n');

      for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
        const block = buffer.slice(0, end);

        buffer = buffer.slice(end + 2);
        emit(block, controller);
      }
    },
    flush(controller) {
      buffer += decoder.decode();

      if (buffer.trim()) emit(buffer, controller);

      if (!completed) throw incomplete();
    }
  });
}

async function failureCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = JSON.parse(
      new TextDecoder().decode(await readBounded(response, maxErrorBytes))
    );

    if (body && typeof body === 'object' && 'error' in body) {
      const error = body.error;

      if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string')
        return error.code;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

/** A fetch for the Responses API that authenticates with the signed-in plan and fences its event stream. */
export function chatGptFetch(access: ChatGptAccess, request: Fetch = globalThis.fetch): Fetch {
  return async (input, init = {}) => {
    const body =
      typeof init.body === 'string'
        ? JSON.stringify(rewriteResponsesBody(requestBody.parse(JSON.parse(init.body))))
        : init.body;
    const signal = init.signal ?? undefined;

    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await waitForToken(access, signal);
      const headers = new Headers(init.headers);

      headers.set('authorization', `Bearer ${token}`);
      headers.set('accept', 'text/event-stream');

      const response = await request(input, { ...init, body, headers, redirect: 'error' });

      if (response.status === 401 && attempt === 0) {
        await response.body?.cancel();
        access.refused(token);
        continue;
      }

      if (response.ok) {
        const stream = response.body
          ?.pipeThrough(boundedStream(maxResponseBytes))
          .pipeThrough(responsesFence());

        return new Response(stream, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers
        });
      }

      throw new ChatGptRequestError(
        requestFailureKind(await failureCode(response), response.status)
      );
    }

    throw new ChatGptRequestError('auth');
  };
}
