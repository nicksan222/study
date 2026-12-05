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
  'the dev proxy streams a committed change over HTTP',
  async ({ onTestFinished, expect }) => {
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
  }
);
