import { createORPCClient } from '@orpc/client';
import { createStudyPortLink } from '@study/server/api';
import type { StudyClient } from '@study/server/api';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { servePort } from './port.ts';
import type { PortServer } from './port.ts';

const { port1, port2 } = new MessageChannel();

let server: PortServer;

let client: StudyClient;

beforeAll(async () => {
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
