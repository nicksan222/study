import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';

import { AppModule } from './app.module.ts';
import { STUDY_OPTIONS } from './core/config/study-options.ts';
import type { StudyOptions } from './core/config/study-options.ts';

export interface ServeOptions extends Partial<StudyOptions> {
  readonly databasePath: string;
  readonly port?: number;
}

export interface StudyServer {
  readonly app: INestApplication;
  readonly url: string;
  close(): Promise<void>;
}

/** Adapters and CORS shared by the process entry point and test applications. */
export function configureApp(app: INestApplication): INestApplication {
  const { allowedOrigins } = app.get<StudyOptions>(STUDY_OPTIONS);

  app.useWebSocketAdapter(new WsAdapter(app));
  app.enableCors({ origin: [...allowedOrigins] });

  return app;
}

/** Listens on loopback; an application that fails to start releases the database. */
export async function listen(app: INestApplication, port = 0): Promise<StudyServer> {
  try {
    configureApp(app);
    await app.listen(port, '127.0.0.1');
  } catch (error) {
    await app.close();

    throw error;
  }

  const address = app.getHttpServer().address() as { port: number };
  let closing: Promise<void> | undefined;

  return {
    app,
    url: `http://127.0.0.1:${address.port}`,
    close: () => (closing ??= app.close())
  };
}

export async function serve({ port, ...options }: ServeOptions): Promise<StudyServer> {
  const app = await NestFactory.create(AppModule.forRoot(options), {
    bodyParser: false,
    logger: false,
    abortOnError: false
  });

  return listen(app, port);
}
