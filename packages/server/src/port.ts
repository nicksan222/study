import 'reflect-metadata';
import type { DynamicModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { libraryStatusMessage } from '#api/library-status';
import type { StudyOptionsInput } from '#core/config';
import { LibraryStatusListener } from '#core/database/web';
import { serveRpcPort } from '#core/rpc';
import type { RpcPort } from '#core/rpc';

import { AppModule } from './app.module.ts';
import { WebModule } from './web.module.ts';

/** A Study server that answers on a message port instead of a socket. */
export interface PortServer {
  close(): Promise<void>;
}

/**
 * Starts the application on the browser host, without an HTTP listener, and answers its
 * procedures on `port`: the entry for a Web Worker. A `MessagePort` must already be started.
 * While another tab holds the library, the start waits and `port` carries a `LibraryStatus`.
 * A failed start releases the database.
 */
export async function servePort(
  port: RpcPort,
  options: StudyOptionsInput = {}
): Promise<PortServer> {
  const app = await NestFactory.createApplicationContext(
    AppModule.forRoot(options, WebModule, libraryStatusOn(port)),
    { logger: ['error', 'warn'], abortOnError: false }
  );

  try {
    await app.init();
    serveRpcPort(app, port);
  } catch (error) {
    await app.close();

    throw error;
  }

  let closing: Promise<void> | undefined;

  return { close: () => (closing ??= app.close()) };
}

class LibraryStatusModule {}

/** Reports on `port` while the library waits for another tab. */
function libraryStatusOn(port: RpcPort): DynamicModule {
  const listener: LibraryStatusListener = {
    changed: (status) => port.postMessage(libraryStatusMessage(status))
  };

  return {
    module: LibraryStatusModule,
    global: true,
    providers: [{ provide: LibraryStatusListener, useValue: listener }],
    exports: [LibraryStatusListener]
  };
}
