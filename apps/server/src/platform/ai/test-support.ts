/** @file Builds ChatGPT Responses event streams and a signed-in loopback peer for provider and agent tests. */

import { Schema } from 'effect';

import { createChatGptModel } from '#server/platform/ai/providers/chatgpt/model';
import { AuthManager } from '#server/platform/ai/providers/chatgpt/session';

/** Fills the fields the Responses decoder requires so cases only state what they exercise. */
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

export const sse = (event: unknown) => `data: ${eventJson(event)}\n\n`;

export const sseHeaders = { headers: { 'content-type': 'text/event-stream' } };

export const messageAdded = {
  type: 'response.output_item.added',
  output_index: 0,
  item: { type: 'message', id: 'm' }
};

export const textDelta = (delta: string) => ({
  type: 'response.output_text.delta',
  item_id: 'm',
  delta
});

export const completed = { type: 'response.completed', response: {} };

export const eventsResponse = (events: unknown[]) =>
  new Response(events.map(sse).join(''), sseHeaders);

/** A complete response whose only output is `text`. */
export const send = (text: string) => eventsResponse([messageAdded, textDelta(text), completed]);

/** Adds and completes one provider output item, such as a function or web search call. */
export const outputItem = (item: object, index = 0) => [
  { type: 'response.output_item.added', output_index: index, item },
  { type: 'response.output_item.done', output_index: index, item: { ...item, status: 'completed' } }
];

export const functionCall = (name: string, input: unknown, callId = 'call1', id = 'item') => ({
  type: 'function_call',
  id,
  call_id: callId,
  name,
  arguments: JSON.stringify(input)
});

/** An event stream that sends `events` at once and stays open until the case pushes or finishes it. */
export function openResponse(...events: unknown[]) {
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

/**
 * Serves `handler` as both OAuth issuer and Responses endpoint of a model signed in with the
 * seeded access token `a` and refresh token `r`.
 */
export async function chatGptPeer(
  handler: (req: Request, body: string) => Response | Promise<Response>,
  run: (model: ReturnType<typeof createChatGptModel>) => Promise<unknown>,
  modelId = 'test'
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
    await run(createChatGptModel({ auth, modelId, baseUrl: server.url.origin }));
  } finally {
    await auth.dispose();
    await server.stop(true);
  }
}
