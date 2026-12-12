import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import { wireJsonSerializers } from '@study/server/api';
import type { StudyClient } from '@study/server/api';
import { spawnScopedProcess, testPolicy } from '@study/server/testing/support';
import type { Page } from 'playwright';

import { test } from './index.ts';

// The server's configuration loads SharedArrayBuffer, which only a cross-origin isolated page has.
const isolated = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp'
};

type Listener = (event: { data: unknown }) => void;

type WorkerStatus = { type: 'ready' } | { type: 'failed'; error: string };

/** Builds the worker bundle with the server's own build script. */
async function buildWorker(directory: string): Promise<void> {
  await using build = spawnScopedProcess([process.execPath, 'run', 'build:web', directory], {
    cwd: Bun.fileURLToPath(new URL('../../../../server', import.meta.url)),
    timeout: testPolicy.processTimeout,
    stdout: 'ignore',
    stderr: 'pipe'
  });

  if ((await build.exited) !== 0) throw new Error(await new Response(build.stderr).text());
}

/** Serves the worker bundle beside a blank isolated page. */
function serveBundle(directory: string) {
  return Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;

      if (path === '/')
        return new Response('<!doctype html>', {
          headers: { ...isolated, 'content-type': 'text/html' }
        });

      const file = Bun.file(`${directory}${path}`);

      return (await file.exists())
        ? new Response(file, { headers: isolated })
        : new Response(null, { status: 404 });
    }
  });
}

/**
 * Starts the worker on the page's MessageChannel and relays the page's end of it to this
 * process, so the oRPC client here talks to the server through the browser's port.
 */
async function connectWorker(page: Page) {
  const listeners = new Set<Listener>();
  let sent = Promise.resolve();

  await page.exposeBinding('fromServer', (_source, data: unknown) => {
    for (const listener of listeners) listener({ data });
  });

  const status = await page.evaluate(
    () =>
      new Promise<WorkerStatus>((resolve) => {
        const worker = new Worker('/worker.js', { type: 'module' });
        const channel = new MessageChannel();
        const fromServer: (data: unknown) => void = Reflect.get(globalThis, 'fromServer');

        channel.port1.addEventListener('message', (event) => fromServer(event.data));
        channel.port1.start();
        Reflect.set(globalThis, 'toServer', (data: unknown) => channel.port1.postMessage(data));
        worker.addEventListener('message', (event) => resolve(event.data), { once: true });
        worker.addEventListener('error', (event) =>
          resolve({ type: 'failed', error: event.message })
        );
        worker.postMessage(null, [channel.port2]);
      })
  );
  const port = {
    on(event: string, listener: Listener) {
      if (event === 'message') listeners.add(listener);
    },
    postMessage(data: unknown) {
      // Chained, so requests reach the page in order and a failed relay fails the test.
      sent = sent.then(() =>
        page.evaluate((message) => Reflect.get(globalThis, 'toServer')(message), data)
      );
    }
  };
  const client: StudyClient = createORPCClient(
    new RPCLink({ port, customJsonSerializers: wireJsonSerializers })
  );

  return { status, client, delivered: () => sent };
}

test('the server worker keeps its database in the origin private file system', async ({
  page,
  context,
  expect
}, info) => {
  const directory = info.outputPath('server-worker');

  await buildWorker(directory);
  using server = serveBundle(directory);

  await page.goto(server.url.href);
  const first = await connectWorker(page);

  expect(first.status).toEqual({ type: 'ready' });
  expect((await first.client.projects.list({ limit: 10 })).items).toEqual([]);

  const project = await first.client.projects.create({ name: 'Worker sentinel' });

  await first.delivered();
  // Closing the page ends its worker, as a reload or a closed tab does.
  await page.close();

  const reopened = await context.newPage();

  await reopened.goto(server.url.href);
  const second = await connectWorker(reopened);

  expect(second.status).toEqual({ type: 'ready' });
  expect((await second.client.projects.list({ limit: 10 })).items).toEqual([
    expect.objectContaining({ id: project.id, name: 'Worker sentinel' })
  ]);
  await second.delivered();
});
