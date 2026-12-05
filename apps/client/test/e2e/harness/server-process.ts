import { createStudyClient, StudyError } from '@study/contracts';
import {
  createControlClient,
  fetchTargetHeader,
  launchedSchema,
  launcher,
  peerGenerateRequestSchema,
  peerModelRequestSchema,
  peerPaths,
  peerSpeechRequestSchema,
  peerToolRequestSchema
} from '@study/server/testing/control';
import type { LaunchOptions } from '@study/server/testing/control';
import type { createAiMock } from '@study/testing';

import type { createVoiceMock } from './voice.ts';

type Ai = ReturnType<typeof createAiMock>;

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
  const models = new Map<string, ReturnType<Ai['remoteModel']>>();

  return {
    async [peerPaths.model](request) {
      const { invocation, id, input } = peerModelRequestSchema.parse(await request.json());

      models.set(invocation, ai.remoteModel(id, input));

      return Response.json(null);
    },
    async [peerPaths.generate](request) {
      const { invocation, answered } = peerGenerateRequestSchema.parse(await request.json());
      const model = models.get(invocation);

      if (!model) throw new Error('Unexpected generation');

      const result = await model.doGenerate({
        prompt: answered ? [{ role: 'tool', content: [] }] : [],
        abortSignal: request.signal
      });

      return Response.json(result);
    },
    async [peerPaths.tool](request) {
      const { id, input } = peerToolRequestSchema.parse(await request.json());

      return Response.json(await ai.remoteTool(id, input, request.signal));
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

/** Owns both the application's standard input and its lifetime. */
export async function launchServer(options: LaunchOptions) {
  const child = Bun.spawn([process.execPath, launcher.entry, JSON.stringify(options)], {
    cwd: launcher.cwd,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit'
  });
  const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let announcement = '';

  try {
    while (!announcement.includes('\n')) {
      const { done, value } = await reader.read();

      if (done) throw new Error(`Application exited before startup (${await child.exited})`);

      announcement += value;
    }

    const { url, control } = launchedSchema.parse(JSON.parse(announcement.split('\n')[0]!));

    return {
      url,
      controlUrl: control,
      client: createStudyClient({ url }),
      control: createControlClient(control),
      async close() {
        child.stdin.end();
        const status = await child.exited;

        if (status !== 0) throw new Error(`Application exited with status ${status}`);
      }
    };
  } catch (error) {
    child.kill();
    await child.exited;

    throw error;
  } finally {
    reader.releaseLock();
  }
}
