import 'reflect-metadata';
import { Controller, Get, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { os } from '@orpc/server';
import type { RouterClient } from '@orpc/server';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { rpcPath } from '../../api/protocol.ts';
import { wireJsonSerializers } from '../../api/wire.ts';
import { RpcRouterService } from './rpc-router.service.ts';
import { RpcController } from './rpc.controller.ts';
import { StudyErrorFilter } from './study-error.filter.ts';

const errors = {
  missing: () => new NotFoundException('Missing resource'),
  internal: () => new InternalServerErrorException('Private detail')
};

@Controller('errors')
class ErrorController {
  @Get('missing')
  missing() {
    throw errors.missing();
  }

  @Get('internal')
  internal() {
    throw errors.internal();
  }
}

const router = {
  wire: {
    fail: os.input(z.enum(['missing', 'internal'])).handler(({ input }) => {
      throw errors[input]();
    }),
    echo: os
      .input(z.object({ bytes: z.instanceof(Uint8Array), id: z.bigint() }))
      .handler(({ input }) => input),
    count: os.input(z.object({ from: z.bigint() })).handler(async function* ({ input, signal }) {
      try {
        for (let value = input.from; ; value++) {
          yield value;
        }
      } finally {
        closed.resolve(signal?.aborted ?? true);
      }
    })
  }
};

const closed = Promise.withResolvers<boolean>();

let app: INestApplication;

let client: RouterClient<typeof router>;

let url: string;

beforeAll(async () => {
  const module = await Test.createTestingModule({
    controllers: [RpcController, ErrorController],
    providers: [
      { provide: RpcRouterService, useValue: { build: () => router } },
      { provide: APP_FILTER, useClass: StudyErrorFilter }
    ]
  }).compile();

  app = module.createNestApplication({ bodyParser: false, logger: false });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as { port: number };

  url = `http://127.0.0.1:${port}`;
  client = createORPCClient(
    new RPCLink({
      url: url + rpcPath,
      customJsonSerializers: wireJsonSerializers
    })
  );
});

afterAll(() => app.close());

test.each([
  ['missing', 404, 'not_found', 'Missing resource'],
  ['internal', 500, 'internal', 'Operation failed']
] as const)(
  'maps %s exceptions consistently over HTTP and oRPC',
  async (input, status, kind, message) => {
    const failure = { kind, message, retryAfterMs: null };
    const response = await fetch(url + '/errors/' + input);

    expect(response.status).toBe(status);
    expect(await response.json()).toStrictEqual(failure);
    await expect(client.wire.fail(input)).rejects.toMatchObject({ status, data: failure });
  }
);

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
  await expect(closed.promise).resolves.toBe(true);
});
