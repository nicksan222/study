import { StudyError } from '@study/contracts';
import {
  fetchTargetHeader,
  peerGenerateRequestSchema,
  peerModelRequestSchema,
  peerPaths,
  peerSpeechRequestSchema,
  peerToolRequestSchema
} from '@study/server/testing/control';
import type { createAiMock } from '@study/testing';

import type { createVoiceMock } from './voice.ts';

type ModelCalls = ReturnType<typeof createAiMock>['transport'];

type PeerHandler = (request: Request) => Promise<Response>;

/** Answers requests at the test application's external service boundaries. */
export function openApplicationPeer(
  ai: ModelCalls | undefined,
  voice: ReturnType<typeof createVoiceMock> | undefined,
  outbound: PeerHandler
) {
  const generations = new Map<string, ReturnType<ModelCalls['generate']>>();
  const handlers = new Map<string, PeerHandler>([
    [
      peerPaths.model,
      async (request) => {
        if (!ai) throw new Error('Model fixture is disabled');

        const { id, input, invocation } = peerModelRequestSchema.parse(await request.json());

        generations.set(invocation, ai.generate(id, input));

        return Response.json(null);
      }
    ],
    [
      peerPaths.generate,
      async (request) => {
        const { invocation, answered } = peerGenerateRequestSchema.parse(await request.json());
        const generate = generations.get(invocation);

        if (!generate) throw new Error('Unknown model invocation');

        return Response.json(await generate(answered, request.signal));
      }
    ],
    [
      peerPaths.tool,
      async (request) => {
        if (!ai) throw new Error('Tool fixture is disabled');

        const { id, input } = peerToolRequestSchema.parse(await request.json());

        return Response.json(await ai.tool(id, input, request.signal));
      }
    ],
    [
      peerPaths.speech,
      async (request) => {
        if (!voice) throw new Error('Speech fixture is disabled');

        const input = peerSpeechRequestSchema.parse(await request.json());

        return Response.json(await voice.transcribe(input, request.signal));
      }
    ],
    [
      peerPaths.fetch,
      async (request) => {
        const target = request.headers.get(fetchTargetHeader);

        if (!target) throw new Error('Missing forwarded request destination');

        if (voice?.ownsDownload(target)) return voice.speechFetch(target, request);

        const headers = new Headers(request.headers);

        headers.delete(fetchTargetHeader);
        headers.delete('host');

        return outbound(new Request(new Request(target, request), { headers }));
      }
    ]
  ]);
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      const handle = handlers.get(new URL(request.url).pathname);

      if (!handle) return new Response(null, { status: 404 });

      try {
        return await handle(request);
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

  return { url: server.url.href, close: () => server.stop(true) };
}
