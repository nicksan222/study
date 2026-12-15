import { $ } from 'bun';
import { createServer } from 'vite-plus';
import type { ViteDevServer } from 'vite-plus';

import { developmentDatabasePath } from './database-path.ts';

const [major = 0, minor = 0, patch = 0] =
  process.versions.bun?.split(/[.-]/).slice(0, 3).map(Number) ?? [];

if (major < 1 || (major === 1 && (minor < 4 || (minor === 4 && patch < 4))))
  throw new Error(
    'Study requires Bun 1.4.4 or newer. Run bun upgrade, then bun install --frozen-lockfile.'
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
  env: { ...process.env, STUDY_DATABASE: database },
  stdin: 'pipe',
  stdout: 'pipe',
  stderr: 'inherit'
});

/** Reads the server's `{"url":...}` announcement, then forwards the rest of its output. */
async function announcedUrl(): Promise<string> {
  const reader = server.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = '';

  for (;;) {
    const { done, value } = await reader.read();

    if (done) throw new Error(`The server exited before listening (code ${await server.exited}).`);

    buffered += value;
    const newline = buffered.indexOf('\n');

    if (newline < 0) continue;

    const { url } = JSON.parse(buffered.slice(0, newline)) as { url: string };

    process.stdout.write(buffered.slice(newline + 1));
    void (async () => {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
        process.stdout.write(chunk.value);
    })();

    return url;
  }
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
  process.env.STUDY_SERVER_URL = await announcedUrl();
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
