import { requireEnvironment } from '@study/env';
import { createStudyClient, StudyError } from '@study/server/api';
import type { createAiMock } from '@study/server/testing/ai-mock';
import {
  createControlClient,
  fetchTargetHeader,
  launchedSchema,
  peerGenerateRequestSchema,
  peerModelRequestSchema,
  peerPaths,
  peerSpeechRequestSchema,
  peerToolRequestSchema
} from '@study/server/testing/control';
import type { LaunchOptions } from '@study/server/testing/control';
import { createTestResources, spawnScopedProcess, testPolicy } from '@study/server/testing/support';

import type { createVoiceMock } from './voice.ts';

type Ai = ReturnType<typeof createAiMock>['transport'];

export interface PeerOptions {
  ai?: Ai;
  voice?: ReturnType<typeof createVoiceMock>;
  fetch: (request: Request) => Promise<Response>;
}

async function forward(request: Request, { fetch: send, voice }: PeerOptions): Promise<Response> {
  const url = request.headers.get(fetchTargetHeader);

  if (!url) throw new Error('Missing forwarded URL');

  const headers = new Headers(request.headers);

  headers.delete(fetchTargetHeader);
  headers.delete('host');
  const target = new Request(url, {
    method: request.method,
    headers,
    body: request.body,
    signal: request.signal
  });

  if (voice?.assets.some((asset) => asset.url === url))
    return voice.speechFetch(url, { signal: request.signal });

  const response = await send(target);

  if (!response.headers.has('content-encoding')) return response;

  // Fetch has decoded the body; HTTP framing must describe the bytes we relay.
  const responseHeaders = new Headers(response.headers);

  responseHeaders.delete('content-encoding');
  responseHeaders.delete('content-length');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders
  });
}

type PeerHandler = (request: Request) => Promise<Response>;

function agentHandlers(ai: Ai): Record<string, PeerHandler> {
  const models = new Map<string, ReturnType<Ai['generate']>>();

  return {
    async [peerPaths.model](request) {
      const { invocation, id, input } = peerModelRequestSchema.parse(await request.json());

      models.set(invocation, ai.generate(id, input));

      return Response.json(null);
    },
    async [peerPaths.generate](request) {
      const { invocation, answered } = peerGenerateRequestSchema.parse(await request.json());
      const model = models.get(invocation);

      if (!model) throw new Error('Unexpected generation');

      const result = await model(answered, request.signal);

      return Response.json(result);
    },
    async [peerPaths.tool](request) {
      const { id, input } = peerToolRequestSchema.parse(await request.json());

      return Response.json(await ai.tool(id, input, request.signal));
    }
  };
}

/** Each browser journey answers only its own server's provider and native speech calls. */
export function openPeer(options: PeerOptions) {
  const { ai, voice } = options;
  const handlers = new Map<string, PeerHandler>(ai ? Object.entries(agentHandlers(ai)) : undefined);

  handlers.set(peerPaths.fetch, (request) => forward(request, options));

  if (voice)
    handlers.set(peerPaths.speech, async (request) =>
      Response.json(
        await voice.transcribe(peerSpeechRequestSchema.parse(await request.json()), request.signal)
      )
    );

  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      try {
        const handle = handlers.get(new URL(request.url).pathname);

        return handle ? await handle(request) : new Response(null, { status: 404 });
      } catch (error) {
        return Response.json(
          {
            error: {
              kind: error instanceof StudyError ? error.kind : undefined,
              message: error instanceof Error ? error.message : String(error)
            }
          },
          { status: 500 }
        );
      }
    }
  });
}

async function startupLine(stdout: ReadableStream<Uint8Array>) {
  const reader = stdout.getReader();
  const decoder = new TextDecoder();
  let output = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) throw new Error(`Study subprocess exited before announcing its ports: ${output}`);

      output += decoder.decode(value, { stream: true });
      const end = output.indexOf('\n');

      if (end >= 0) return launchedSchema.parse(JSON.parse(output.slice(0, end)));
    }
  } finally {
    reader.releaseLock();
  }
}

/** Starts one real application and leaves its loopback control surface in the test process. */
export async function launchServer(options: LaunchOptions) {
  const { STUDY_E2E_SERVER } = requireEnvironment('STUDY_E2E_SERVER');

  await using resources = createTestResources();
  const child = spawnScopedProcess([STUDY_E2E_SERVER, JSON.stringify(options)], {
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit'
  });

  resources.defer(() => child[Symbol.asyncDispose]());

  const deadline = Promise.withResolvers<never>();
  const timer = setTimeout(
    () => deadline.reject(new Error('Study subprocess did not announce its ports')),
    testPolicy.processStartupTimeout
  );
  const launched = await Promise.race([startupLine(child.stdout), deadline.promise]).finally(() =>
    clearTimeout(timer)
  );
  const owner = resources.move();

  return {
    url: launched.url,
    controlUrl: launched.control,
    client: createStudyClient({
      url: launched.url,
      // Direct fixture reads can sit idle across a browser interaction or a server restart.
      fetch: (request) => fetch(request, { keepalive: false })
    }),
    control: createControlClient(launched.control),
    close: owner.close
  };
}
