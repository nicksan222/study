/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Runs the Study server inside a browser Web Worker.                                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Boots the application module on a WebAssembly database kept in the origin private      │
 * │   file system, so its data survives the worker, a reload and a closed tab.               │
 * │ - Serves the oRPC router over the first `MessagePort` it receives, with the HTTP         │
 * │   server's serializers and failure translation.                                          │
 * │ - Reports `ready` or `failed` to its owner once boot settles.                            │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Loaded by `build.ts` after the browser runtime installs. One worker per origin holds     │
 * │ the database; another fails to boot with `failed` while the first lives.                 │
 * │ Needs a cross-origin isolated owner: the configuration module loads SharedArrayBuffer.   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { NestFactory } from '@nestjs/core';
import { onError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/message-port';

import { wireJsonSerializers } from '../src/api/wire.ts';
import { AppModule } from '../src/app.module.ts';
import { throwRpcFailure } from '../src/core/rpc/failures.ts';
import { RpcRouterService } from '../src/core/rpc/rpc-router.service.ts';

/** What the worker posts to its owner once boot settles. */
type WorkerStatus = { type: 'ready' } | { type: 'failed'; error: string };

/** The database's name in the origin's storage pool, which only this worker reads. */
const databasePath = '/study.sqlite';

async function serve(port: MessagePort): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule.forRoot({ databasePath }), {
    logger: false,
    abortOnError: false
  });
  const handler = new RPCHandler(app.get(RpcRouterService).build(), {
    customJsonSerializers: wireJsonSerializers,
    clientInterceptors: [onError(throwRpcFailure)]
  });

  handler.upgrade(port, { context: {} });
  port.start();
}

self.addEventListener(
  'message',
  (event: MessageEvent) => {
    const [port] = event.ports;
    const report = (status: WorkerStatus) => self.postMessage(status);

    if (!port) return report({ type: 'failed', error: 'Expected a MessagePort' });

    serve(port).then(
      () => report({ type: 'ready' }),
      (error: unknown) =>
        report({ type: 'failed', error: error instanceof Error ? (error.stack ?? '') : `${error}` })
    );
  },
  { once: true }
);
