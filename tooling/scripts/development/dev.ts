import { inheritedEnvironment, setEnvironment } from '@study/env';
import { $ } from 'bun';
import { createServer } from 'vite-plus';
import type { ViteDevServer } from 'vite-plus';

import { developmentDatabasePath } from './database-path.ts';

/** The oldest Bun whose APIs the server and the client build rely on. */
const minimumBun = '1.4.4';

if (!Bun.semver.satisfies(Bun.version, `>=${minimumBun}`))
  throw new Error(
    `Study requires Bun ${minimumBun} or newer. Run bun upgrade, then bun install --frozen-lockfile.`
  );

const root = Bun.fileURLToPath(new URL('../../..', import.meta.url));

/** The app to develop, `bun dev <app>`; its own `vite.config.ts` serves the client. */
const app = process.argv[2] ?? 'desktop';

const appConfig = `${root}/apps/${app}/vite.config.ts`;

if (!(await Bun.file(`${root}/apps/${app}/backend.ts`).exists()))
  throw new Error(`apps/${app} is not a Study app; run bun dev <app>, such as bun dev desktop.`);

const database = developmentDatabasePath();

await $`mkdir -p ${Bun.fileURLToPath(new URL('.', Bun.pathToFileURL(database)))}`;

const server = Bun.spawn([process.execPath, 'src/main.ts'], {
  cwd: `${root}/packages/server`,
  env: inheritedEnvironment({ STUDY_DATABASE: database }),
  stdin: 'pipe',
  stdout: 'pipe',
  stderr: 'inherit'
});

/** Forwards the server's output, except its first line: the `{"url":...}` it listens on. */
function announcedUrl(): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  let firstLine: string | undefined = '';

  void server.stdout.pipeThrough(new TextDecoderStream()).pipeTo(
    new WritableStream({
      write(chunk) {
        if (firstLine === undefined) return void process.stdout.write(chunk);

        firstLine += chunk;
        const newline = firstLine.indexOf('\n');

        if (newline < 0) return;

        resolve((JSON.parse(firstLine.slice(0, newline)) as { url: string }).url);
        process.stdout.write(firstLine.slice(newline + 1));
        firstLine = undefined;
      },
      async close() {
        reject(new Error(`The server exited before listening (code ${await server.exited}).`));
      }
    })
  );

  return promise;
}

let web: ViteDevServer | undefined;

let closing: Promise<void> | undefined;

const close = () =>
  (closing ??= (async () => {
    try {
      await web?.close();
    } finally {
      await server.stdin.end();
      await server.exited;
    }
  })());

try {
  setEnvironment('STUDY_SERVER_URL', await announcedUrl());
  web = await createServer({
    // Watch mode must not observe Vite's disposable bundled configuration files.
    configLoader: 'native',
    configFile: appConfig
  });
  await web.listen();
  web.printUrls();
} catch (error) {
  await close();

  throw error;
}

void server.exited.then((code) => {
  if (closing === undefined) {
    process.exitCode = code || 1;
    void web?.close();
  }
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void close().catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
  });
}
