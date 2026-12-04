import { createStudyClient } from '@study/contracts';
import { test } from '@study/testing';
import { createServer } from 'vite-plus';

import { testApplication } from '#tooling/testing/application';

import { studyRpcProxy } from './rpc-proxy.ts';

function listeningUrl(web: Awaited<ReturnType<typeof createServer>>) {
  const address = web.httpServer?.address();

  if (!address || typeof address === 'string') throw new Error('Vite is not listening on TCP');

  return `http://127.0.0.1:${address.port}`;
}

/** Bun's client accepts request headers, which browsers reserve for themselves. */
const BunWebSocket = WebSocket as unknown as new (
  url: string,
  options: { readonly headers: Record<string, string> }
) => WebSocket;

/** Resolves with the close code once the socket settles; the server echoes the first message. */
function exchange(url: string, origin: string) {
  const socket = new BunWebSocket(url, { headers: { origin } });
  const settled = Promise.withResolvers<{ echoed: string | null; code: number }>();
  let echoed: string | null = null;

  socket.addEventListener('open', () => socket.send('ping'));
  socket.addEventListener('message', (event) => {
    echoed = String(event.data);
    socket.close(1000);
  });
  socket.addEventListener('close', (event) => settled.resolve({ echoed, code: event.code }));

  return settled.promise;
}

test.unit.stable(
  'the browser dev proxy keeps RPC available across Vite restarts',
  async ({ onTestFinished, expect }) => {
    const app = await testApplication({ onTestFinished });
    const web = await createServer({
      configFile: Bun.fileURLToPath(
        new URL('../../../apps/client/vite.config.ts', import.meta.url)
      ),
      server: { host: '127.0.0.1', port: 0, hmr: false, proxy: studyRpcProxy(app.url) },
      optimizeDeps: { noDiscovery: true }
    });

    try {
      await web.listen();
      const client = createStudyClient({ url: () => listeningUrl(web) });

      expect((await client.settings.appSettings({})).appearance).toBe(2);
      await web.restart();
      expect((await client.settings.appSettings({})).appearance).toBe(2);
    } finally {
      await web.close();
    }
  }
);

test.unit.stable(
  'the dev proxy forwards same-origin sockets and refuses foreign origins',
  async ({ expect }) => {
    const origins: Array<string | null> = [];
    const upstream = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(request, server) {
        origins.push(request.headers.get('origin'));

        return server.upgrade(request)
          ? undefined
          : new Response('Upgrade required', { status: 426 });
      },
      websocket: {
        message(socket, message) {
          socket.send(message);
        }
      }
    });
    const web = await createServer({
      configFile: false,
      server: {
        host: '127.0.0.1',
        port: 0,
        hmr: false,
        proxy: studyRpcProxy(upstream.url.origin)
      }
    });

    try {
      await web.listen();
      const base = listeningUrl(web);
      const socketUrl = `${base.replace('http:', 'ws:')}/rpc/live`;

      expect(await exchange(socketUrl, 'https://evil.example')).toMatchObject({ echoed: null });
      expect(origins).toEqual([]);
      expect(await exchange(socketUrl, base)).toEqual({ echoed: 'ping', code: 1000 });
      expect(origins).toEqual([null]);
    } finally {
      await web.close();
      await upstream.stop(true);
    }
  }
);
