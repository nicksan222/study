/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Runs the Study server inside a browser Web Worker.                                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Boots the application module on a WebAssembly database kept in the origin private      │
 * │   file system, so its data survives the worker, a reload and a closed tab.               │
 * │ - Serves the oRPC router over the first `MessagePort` it receives, with the HTTP         │
 * │   server's serializers and failure translation.                                          │
 * │ - Holds the origin's database lock for its life before opening the database; reports     │
 * │   `waiting` while another worker holds it and boots once the browser releases it.        │
 * │ - Reports `ready` or `failed` to its owner once boot settles.                            │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Loaded by `build.ts` after the browser runtime installs. One worker per origin holds     │
 * │ the database; others wait for its lock, which the browser frees when that worker ends.   │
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
import type { Language } from '../src/settings/entities/app-settings.entity.ts';
import { SettingsService } from '../src/settings/settings.service.ts';
import { openSyncMetadata } from './runtime/sync-metadata.ts';

/** The database's name in the origin's storage pool, which only this worker reads. */
const databasePath = 'study.sqlite';

/** The Web Lock naming the database's owner; the browser releases it when that worker ends. */
const ownerLock = 'study.database';

/** Resolves once this worker holds `ownerLock`, which it keeps until it ends. */
function ownDatabase(onWaiting: () => void): Promise<void> {
  const owned = Promise.withResolvers<void>();
  const hold = () => {
    owned.resolve();

    return new Promise<never>(() => undefined);
  };

  navigator.locks
    .request(ownerLock, { ifAvailable: true }, (lock) => {
      if (lock) return hold();

      onWaiting();

      return navigator.locks.request(ownerLock, hold);
    })
    .catch(owned.reject);

  return owned.promise;
}

async function serve(port: MessagePort, language?: Language): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule.forRoot({ databasePath }), {
    logger: false,
    abortOnError: false
  });

  if (language !== undefined) await app.get(SettingsService).adoptLanguage(language);

  const handler = new RPCHandler(app.get(RpcRouterService).build(), {
    customJsonSerializers: wireJsonSerializers,
    clientInterceptors: [onError(throwRpcFailure)]
  });

  handler.upgrade(port, { context: {} });
  port.start();
}

export async function start(event: MessageEvent<{ language?: Language } | null>): Promise<void> {
  const [port] = event.ports;

  if (!port) throw new Error('Expected a MessagePort');

  await ownDatabase(() => self.postMessage({ type: 'waiting' }));
  const storage = await openSyncMetadata(databasePath, await navigator.storage.getDirectory());

  Object.defineProperty(globalThis, 'localStorage', { value: storage });
  await serve(port, event.data?.language);
  self.postMessage({ type: 'ready' });
}
