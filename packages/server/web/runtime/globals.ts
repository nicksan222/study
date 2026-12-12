/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Gives a Web Worker the process globals the server reads at load and boot time.     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Installs decorator metadata, `Buffer`, `process`, `setImmediate` and the `Bun` global. │
 * │ - Returns Node-shaped timer handles, because Nest workflows call `unref()` on them.      │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The build's entry installs it before any server module. Signals and exits are inert.     │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import 'reflect-metadata';
import { bun, useHashes } from './bun.ts';

type Timer = (handler: () => void, ms?: number, ...values: unknown[]) => unknown;

/** Bun's browser polyfills for Node built-ins, which first-party modules may not import. */
type Polyfills = {
  Buffer: unknown;
  process: object;
  createHash: Parameters<typeof useHashes>[0];
};

const scope = globalThis as Record<string, unknown>;

/** Installs the globals before the server's modules load; the build's entry calls it first. */
export function install(polyfills: Polyfills): void {
  scope.global = globalThis;
  scope.Buffer = polyfills.Buffer;
  scope.process = hostProcess(polyfills.process);
  scope.Bun = bun;
  scope.setImmediate = (handler: () => void, ...values: unknown[]) =>
    setTimeout(handler, 0, ...values);
  scope.clearImmediate = (handle: unknown) => clearTimeout(handle as number);
  // Bun's browser `node:util` reads this binding inside `promisify`.
  scope.kCustomPromisifiedSymbol = Symbol.for('nodejs.util.promisify.custom');
  useHashes(polyfills.createHash);
  wrapTimers();
}

function hostProcess(process: object): object {
  const host: object = Object.assign(
    { ...process },
    {
      env: {},
      platform: 'browser',
      argv: [],
      execArgv: [],
      cwd: () => '/',
      on: () => host,
      once: () => host,
      off: () => host,
      removeListener: () => host,
      emitWarning: () => {},
      hrtime: Object.assign(
        (previous?: [number, number]): [number, number] => {
          const nanoseconds = Math.round(performance.now() * 1e6);
          const now: [number, number] = [Math.floor(nanoseconds / 1e9), nanoseconds % 1e9];

          return previous ? [now[0] - previous[0], now[1] - previous[1]] : now;
        },
        { bigint: () => BigInt(Math.round(performance.now() * 1e6)) }
      )
    }
  );

  return host;
}

/** Returns Node-shaped timer handles from the browser's timers. */
function wrapTimers(): void {
  for (const [set, clear] of [
    ['setTimeout', 'clearTimeout'],
    ['setInterval', 'clearInterval']
  ] as const) {
    const start = globalThis[set].bind(globalThis) as Timer;
    const stop = globalThis[clear].bind(globalThis);

    scope[set] = (handler: () => void, ms?: number, ...values: unknown[]) => {
      const id = start(handler, ms, ...values) as number;
      const handle = {
        id,
        ref: () => handle,
        unref: () => handle,
        hasRef: () => true,
        refresh: () => handle,
        close: () => (stop(id), handle),
        [Symbol.toPrimitive]: () => id
      };

      return handle;
    };
    scope[clear] = (handle: unknown) =>
      stop(
        typeof handle === 'object' && handle ? (handle as { id: number }).id : (handle as number)
      );
  }
}
