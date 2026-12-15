import { createStudyClient } from '@study/server/api';
import { createServer } from 'vite-plus';
import { test } from 'vite-plus/test';

import { testApplication } from '#tooling/testing/application';

import { studyRpcProxy } from './rpc-proxy.ts';

function listeningUrl(web: Awaited<ReturnType<typeof createServer>>) {
  const address = web.httpServer?.address();

  if (!address || typeof address === 'string') throw new Error('Vite is not listening on TCP');

  return `http://127.0.0.1:${address.port}`;
}

test('the browser dev proxy keeps RPC available across Vite restarts', async ({
  onTestFinished,
  expect
}) => {
  const app = await testApplication({ onTestFinished });
  const web = await createServer({
    configFile: Bun.fileURLToPath(new URL('../../../apps/desktop/vite.config.ts', import.meta.url)),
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
});

test('the dev proxy streams a committed change over HTTP', async ({ onTestFinished, expect }) => {
  const app = await testApplication({ onTestFinished });
  const web = await createServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0, hmr: false, proxy: studyRpcProxy(app.url) }
  });
  const controller = new AbortController();

  try {
    await web.listen();
    const base = listeningUrl(web);
    const client = createStudyClient({ url: base });
    const stream = await client.system.changes({}, { signal: controller.signal });

    await client.projects.create({ name: 'Proxy stream' });

    const event = await stream.next();

    expect(event.value).toContain('projects');
  } finally {
    controller.abort();
    await web.close();
  }
});

test('the dev proxy ends a stream when the server drops it', async ({ expect }) => {
  const sent = Promise.withResolvers<void>();
  const upstream = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      new Response(
        new ReadableStream({
          async pull(controller) {
            controller.enqueue(new TextEncoder().encode(': open\n\n'));
            await sent.promise;
            controller.error(new Error('server stopped'));
          }
        }),
        { headers: { 'content-type': 'text/event-stream' } }
      )
  });
  const web = await createServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0, hmr: false, proxy: studyRpcProxy(upstream.url.href) }
  });

  try {
    await web.listen();
    const response = await fetch(`${listeningUrl(web)}/rpc/system/changes`);
    const reader = response.body!.getReader();

    await reader.read();
    sent.resolve();
    await expect(reader.read()).rejects.toThrow();
  } finally {
    await web.close();
    await upstream.stop(true);
  }
});
