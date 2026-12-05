import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module.ts';
import { STUDY_OPTIONS } from './core/config/study-options.ts';
import type { StudyOptions, StudyOptionsInput } from './core/config/study-options.ts';
import { studyObserve } from './core/observability/observe.module.ts';
import { ServerLogger } from './core/observability/server-logger.ts';
import { setupOpenApiUi } from './core/rpc/openapi-ui.ts';

export interface ServeOptions extends StudyOptionsInput {
  readonly port?: number;
  readonly observe?: boolean;
}

export interface StudyServer {
  readonly app: INestApplication;
  readonly url: string;
  close(): Promise<void>;
}

export const applicationOptions: NestApplicationOptions = {
  bodyParser: false,
  logger: false,
  abortOnError: false,
  // Change and progress streams are open for the life of their clients.
  forceCloseConnections: true
};

/** CORS shared by the process entry point and test applications. */
function configureApp(app: INestApplication): INestApplication {
  const { allowedOrigins } = app.get<StudyOptions>(STUDY_OPTIONS);

  app.enableCors({ origin: [...allowedOrigins] });
  setupOpenApiUi(app);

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

export async function serve({
  port,
  observe,
  ...options
}: ServeOptions = {}): Promise<StudyServer> {
  const telemetry = observe ? studyObserve() : undefined;
  const app = await NestFactory.create(AppModule.forRoot(options, telemetry?.module), {
    ...applicationOptions,
    logger: new ServerLogger(),
    instrument: telemetry?.instrument
  });

  return listen(app, port);
}

/** Connects the parent-process lifetime to Nest shutdown before announcing the listening URL. */
export function announceServer(
  address: { readonly url: string; readonly control?: string },
  shutdown: () => Promise<unknown>
): void {
  const reportFailure = (error: unknown) => {
    Logger.error(error, 'Server');
    process.exitCode = 1;
  };
  let closing: Promise<unknown> | undefined;
  const close = () => {
    closing ??= Promise.resolve()
      .then(shutdown)
      .catch(reportFailure)
      .finally(() => {
        process.stdin.destroy();
      });
  };

  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, close);

  process.stdin.resume();
  process.stdin.once('end', close);
  void Bun.write(Bun.stdout, `${JSON.stringify(address)}\n`).catch(
    (error: NodeJS.ErrnoException) => {
      // The parent can disappear while Nest starts, before it reads the readiness line.
      if (error.code !== 'EPIPE') reportFailure(error);

      close();
    }
  );
}
