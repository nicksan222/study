import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { os } from '@orpc/server';
import type { RouterClient } from '@orpc/server';
import { rpcPath, wireJsonSerializers } from '@study/contracts';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { RpcRouterService } from './rpc-router.service.ts';
import { RpcController } from './rpc.controller.ts';

const router = {
  wire: {
    echo: os
      .input(z.object({ bytes: z.instanceof(Uint8Array), id: z.bigint() }))
      .handler(({ input }) => input),
    count: os.input(z.object({ from: z.bigint() })).handler(async function* ({ input, signal }) {
      try {
        yield input.from;
        yield input.from + 1n;
        yield input.from + 2n;

        if (!signal?.aborted)
          await new Promise<void>((resolve) => {
            signal?.addEventListener('abort', () => resolve(), { once: true });
          });
      } finally {
        streamClosed.resolve(signal?.aborted ?? false);
      }
    })
  }
};

const streamClosed = Promise.withResolvers<boolean>();

let app: INestApplication;

let client: RouterClient<typeof router>;

beforeAll(async () => {
  const module = await Test.createTestingModule({
    controllers: [RpcController],
    providers: [{ provide: RpcRouterService, useValue: { router } }]
  }).compile();

  app = module.createNestApplication({ bodyParser: false, logger: false });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as { port: number };

  client = createORPCClient(
    new RPCLink({
      url: `http://127.0.0.1:${port}${rpcPath}`,
      customJsonSerializers: wireJsonSerializers
    })
  );
});

afterAll(() => app.close());

test('bytes and bigints cross the HTTP route unchanged', async () => {
  const bytes = Uint8Array.from([0, 1, 127, 128, 255]);
  const id = 2n ** 63n - 1n;
  const echoed = await client.wire.echo({ bytes, id });

  expect(echoed.bytes).toBeInstanceOf(Uint8Array);
  expect([...echoed.bytes]).toStrictEqual([...bytes]);
  expect(echoed.id).toBe(id);
});

test('event iterators stream over the HTTP route until the client aborts', async () => {
  const controller = new AbortController();
  const values = await client.wire.count({ from: 2n ** 62n }, { signal: controller.signal });
  const received: bigint[] = [];

  for await (const value of values) {
    received.push(value);

    if (received.length === 3) break;
  }

  controller.abort();

  expect(received).toStrictEqual([2n ** 62n, 2n ** 62n + 1n, 2n ** 62n + 2n]);
  await expect(streamClosed.promise).resolves.toBe(true);
});
