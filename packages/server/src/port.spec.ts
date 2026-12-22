import { createORPCClient } from '@orpc/client';
import { createStudyPortLink } from '@study/server/api';
import type { StudyClient } from '@study/server/api';
import { testPolicy } from '@study/server/testing/support';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { servePort } from './port.ts';
import type { PortServer } from './port.ts';

const { port1, port2 } = new MessageChannel();

let server: PortServer;

let client: StudyClient;

const { setTimeout, setInterval, clearTimeout, clearInterval } = globalThis;

/**
 * Gives this process a browser's timers: a timer is a number, and clearing one converts its
 * argument to a number.
 */
function useBrowserTimers() {
  Object.assign(globalThis, {
    setTimeout: (callback: () => void, delay?: number) => Number(setTimeout(callback, delay)),
    setInterval: (callback: () => void, delay?: number) => Number(setInterval(callback, delay)),
    clearTimeout: (timer: unknown) => clearTimeout(Number(timer)),
    clearInterval: (timer: unknown) => clearInterval(Number(timer))
  });
}

beforeAll(async () => {
  useBrowserTimers();
  port1.start();
  port2.start();
  server = await servePort(port1, { databasePath: ':memory:' });
  client = createORPCClient(createStudyPortLink(port2));
});

afterAll(async () => {
  try {
    await server?.close();
  } finally {
    port1.close();
    port2.close();
    Object.assign(globalThis, { setTimeout, setInterval, clearTimeout, clearInterval });
  }
});

test('a server without a listener answers procedures over its port', async () => {
  const created = await client.projects.create({ name: 'Over a port' });

  expect(await client.projects.get({ id: created.id })).toStrictEqual(created);
});

test('a rejected call reaches the caller as its failure kind', async () => {
  await expect(client.projects.create({ name: '' })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
});

test(
  'an uploaded file is extracted on a host whose timers are numbers',
  async () => {
    const controller = new AbortController();
    const changes = await client.system.changes({}, { signal: controller.signal });

    try {
      const source = await client.sources.create({
        projectId: null,
        name: 'counts.txt',
        bytes: new TextEncoder().encode('Sample counts')
      });

      for await (const _change of changes)
        if (await client.sources.currentExtraction({ id: source.id })) break;

      const extraction = await client.sources.currentExtraction({ id: source.id });

      expect(extraction?.document.blocks).toHaveLength(1);
    } finally {
      controller.abort();
    }
  },
  testPolicy.asyncTimeout
);
