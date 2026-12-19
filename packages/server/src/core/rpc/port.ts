import type { INestApplicationContext } from '@nestjs/common';
import { onError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/message-port';

import { wireJsonSerializers } from '#api/wire';

import { throwRpcFailure } from './failures.ts';
import { RpcRouterService } from './rpc-router.service.ts';

/** A message port, or a worker's own scope, that carries procedure calls. */
export type RpcPort = Parameters<RPCHandler<Record<never, never>>['upgrade']>[0];

/** Answers every procedure of `app` on `port`, with the wire codec and failures of the HTTP route. */
export function serveRpcPort(app: INestApplicationContext, port: RpcPort): void {
  const handler = new RPCHandler(app.get(RpcRouterService).build(), {
    customJsonSerializers: wireJsonSerializers,
    clientInterceptors: [onError(throwRpcFailure)]
  });

  handler.upgrade(port, { context: {} });
}
