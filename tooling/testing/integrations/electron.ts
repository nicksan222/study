/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Controls one isolated Electron application over local DevTools transport.          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Starts the installed application, connects to its page and collects its output.        │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Applications receive a disposable profile and home directory, never the host ones.       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { inheritedEnvironment } from '@study/env';
import { spawnScopedProcess } from '@study/server/testing/support';

import { connectDevTools } from './devtools.ts';
import { path } from './filesystem.ts';
import { requireIntegrationContainer } from './guard.ts';

export type Evaluate = (expression: string) => Promise<unknown>;

async function unusedPort() {
  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: { data() {} }
  });
  const port = server.port;

  server.stop();

  return port;
}

async function connectPage(port: number, url: string) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = (await response.json()) as {
    type: string;
    url: string;
    webSocketDebuggerUrl: string;
  }[];
  const pages = targets.filter((target) => target.type === 'page');
  const page = pages.find((target) => target.url.includes(url)) ?? pages[0];

  if (!page) throw new Error('The application page is not ready');

  return connectDevTools(page.webSocketDebuggerUrl);
}

/**
 * Starts the provider's application inside `directory`. `ready` drives its first screens and
 * answers whether the test can begin; `url` is part of the address of the window to control.
 */
export async function startElectron(
  provider: string,
  directory: string,
  { url, ready }: { url: string; ready(evaluate: Evaluate): Promise<boolean> }
) {
  const executable = await requireIntegrationContainer(provider);
  const port = await unusedPort();
  const app = spawnScopedProcess({
    cmd: [
      executable,
      `--user-data-dir=${path.join(directory, 'profile')}`,
      `--remote-debugging-port=${port}`,
      '--remote-debugging-address=127.0.0.1',
      '--no-sandbox'
    ],
    env: { ...inheritedEnvironment(), HOME: directory },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe'
  });
  const output = Promise.all([new Response(app.stdout).text(), new Response(app.stderr).text()]);
  let connection: Awaited<ReturnType<typeof connectPage>> | undefined;
  const close = async () => {
    connection?.close();
    await app[Symbol.asyncDispose]();
    await Bun.write(path.join(directory, 'app.log'), (await output).join('\n'));
  };

  try {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (app.exitCode !== null) throw new Error(`${provider} exited with ${app.exitCode}`);

      connection ??= await connectPage(port, url).catch(() => undefined);

      if (connection && (await ready(connection.evaluate)))
        return { evaluate: connection.evaluate, close };

      await Bun.sleep(200);
    }

    throw new Error(
      `${provider} did not open: ${await connection?.evaluate('document.body.innerText')}`
    );
  } catch (error) {
    await close();

    throw error;
  }
}
