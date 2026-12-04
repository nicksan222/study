import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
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
      .handler(({ input }) => input)
  }
};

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
