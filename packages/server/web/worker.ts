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
 * │ - Saves the language its owner starts in when the library has never saved one, before    │
 * │   serving, so a new library's first run keeps the language it is shown in.               │
 * │ - Reports `ready` or `failed` to its owner once boot settles, with the failure's reason. │
 * │ - Deletes the stored library when its owner asks after a `database.unsupported_baseline` │
 * │   failure; it still holds the lock and no connection is open, then reports `reset`.      │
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

import { StudyError } from '../src/api/errors.ts';
import { wireJsonSerializers } from '../src/api/wire.ts';
import { AppModule } from '../src/app.module.ts';
import { deleteWebLibrary } from '../src/core/database/files.web.ts';
import { throwRpcFailure } from '../src/core/rpc/failures.ts';
import { RpcRouterService } from '../src/core/rpc/rpc-router.service.ts';
import type { Language } from '../src/settings/entities/app-settings.entity.ts';
import { SettingsService } from '../src/settings/settings.service.ts';

/** What the worker posts to its owner: `waiting` while another holds the database, then the boot. */
type WorkerStatus =
  | { type: 'waiting' }
  | { type: 'ready' }
  | { type: 'failed'; error: string; reason?: string }
  | { type: 'reset'; error?: string };

/** What the owner sends with the port: the language its screens start in. */
type WorkerStart = { language?: Language } | null;

/** The database's name in the origin's storage pool, which only this worker reads. */
const databasePath = '/study.sqlite';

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

function describe(error: unknown): string {
  return error instanceof Error ? (error.stack ?? '') : `${error}`;
}

/** After the person chooses a new library, deletes the stored one so the next boot starts empty. */
function offerReset(report: (status: WorkerStatus) => void): void {
  self.addEventListener('message', ({ data }: MessageEvent<{ type?: string }>) => {
    if (data?.type !== 'reset') return;

    deleteWebLibrary(databasePath).then(
      () => report({ type: 'reset' }),
      (error: unknown) => report({ type: 'reset', error: describe(error) })
    );
  });
}

async function serve(port: MessagePort, start: WorkerStart): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule.forRoot({ databasePath }), {
    logger: false,
    abortOnError: false
  });

  if (start?.language !== undefined) app.get(SettingsService).adoptLanguage(start.language);

  const handler = new RPCHandler(app.get(RpcRouterService).build(), {
    customJsonSerializers: wireJsonSerializers,
    clientInterceptors: [onError(throwRpcFailure)]
  });

  handler.upgrade(port, { context: {} });
  port.start();
}

self.addEventListener(
  'message',
  (event: MessageEvent<WorkerStart>) => {
    const [port] = event.ports;
    const report = (status: WorkerStatus) => self.postMessage(status);

    if (!port) return report({ type: 'failed', error: 'Expected a MessagePort' });

    ownDatabase(() => report({ type: 'waiting' }))
      .then(() => serve(port, event.data))
      .then(
        () => report({ type: 'ready' }),
        (error: unknown) => {
          const reason = error instanceof StudyError ? error.reason : undefined;

          if (reason === 'database.unsupported_baseline') offerReset(report);

          report({ type: 'failed', error: describe(error), ...(reason ? { reason } : {}) });
        }
      );
  },
  { once: true }
);
