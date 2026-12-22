import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';

import type { StudyOptionsInput } from '#core/config';
import { serveRpcPort } from '#core/rpc';
import type { RpcPort } from '#core/rpc';
import { installNodeTimers } from '#core/workflows/web';

import { AppModule } from './app.module.ts';
import { WebModule } from './web.module.ts';

/** A Study server that answers on a message port instead of a socket. */
export interface PortServer {
  close(): Promise<void>;
}

/**
 * Starts the application on the browser host, without an HTTP listener, and answers its
 * procedures on `port`: the entry for a Web Worker. A `MessagePort` must already be started.
 * A failed start releases the database.
 */
export async function servePort(
  port: RpcPort,
  options: StudyOptionsInput = {}
): Promise<PortServer> {
  installNodeTimers();

  const app = await NestFactory.createApplicationContext(AppModule.forRoot(options, WebModule), {
    logger: ['error', 'warn'],
    abortOnError: false
  });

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
