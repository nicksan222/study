/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Builds the Study server as a browser Web Worker script.                            │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Bundles `worker.ts` for the browser with Bun, beside the SQLite WebAssembly binary.    │
 * │ - Substitutes browser runtimes for Bun and Node modules a worker lacks, and the          │
 * │   WebAssembly SQLite runtime for the host driver.                                        │
 * │ - Compiles first-party TypeScript with the legacy decorators Nest's metadata needs.      │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Server sources keep their Bun calls; the substitutions below are the only seam. A        │
 * │ module the worker cannot provide links to a value that throws when used.                 │
 * │ Run as `bun run build:web [outdir]`; the output defaults to `target/web-worker`.         │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { BunPlugin } from 'bun';

const sources = new URL('../src/', import.meta.url).pathname;

const runtime = (name: string) => new URL(`runtime/${name}`, import.meta.url).pathname;

/** Module source replaced in the browser, keyed by its path under `src/`. */
const replaced: Record<string, string> = {
  'core/database/sqlite-runtime.ts': `export { openWebSqlite as openSqlite, deserializeWebSqlite as deserializeSqlite } from '${sources}core/database/sqlite-runtime.web.ts';`,
  'core/database/ownership.service.ts': `export { WebOwnershipService as OwnershipService } from '${sources}core/database/ownership.web.ts';`,
  'core/backups/restore-activation.ts': `export { noRestoreGeneration as appliedRestoreGeneration } from '${sources}core/backups/restore-activation.web.ts';
export { activateStagedLibrary as activatePendingRestore, stageWebLibrary as stageLibrary } from '${sources}core/database/files.web.ts';`,
  // Snapshots keep the host's file helper, which throws in a worker when called.
  'core/database/files.ts': `export { ensurePoolFile as ensurePrivateFile } from '${sources}core/database/files.web.ts';
export { replaceFile } from '${sources}core/database/files.ts';`,
  // The cheerio-based HTML, Office and spreadsheet decoders cannot run in a worker.
  'sources/decoders/capability.decoder.ts': `import { decoderPath as hostDecoderPath } from '${sources}sources/decoders/capability.decoder.ts';
import { bundledDecoderPath } from '${sources}sources/support/worker-decoders.ts';
export { fetchedPageKind } from '${sources}sources/decoders/capability.decoder.ts';
export const decoderPath = (input: Parameters<typeof hostDecoderPath>[0]) => bundledDecoderPath(hostDecoderPath(input));`
};

/** Runtime modules a worker lacks, served by a browser implementation. */
const standIns: Record<string, string> = {
  bun: runtime('bun.ts'),
  'bun:wrap': runtime('decorators.ts'),
  async_hooks: runtime('async-hooks.ts'),
  'timers/promises': runtime('timers-promises.ts')
};

/** Node modules Bun polyfills for the browser, completed by `runtime/polyfills.ts`. */
const polyfilled =
  /^(?:node:)?(?:crypto|url|util|os|stream|http|https|events|path|buffer|zlib|string_decoder|querystring|assert|tty|timers|punycode)$/;

/** Node modules Bun has no browser polyfill for, implemented whole by `runtime/polyfills.ts`. */
const unpolyfilled = new Set(['perf_hooks', 'diagnostics_channel']);

/**
 * Modules a worker cannot provide: host I/O, Bun's SQLite driver, optional Nest peers, and
 * cheerio, whose browser build lacks the byte decoder the HTML source decoder imports.
 */
const unavailable = new RegExp(
  [
    '(?:node:)?(?:fs|fs/promises|net|tls|child_process|worker_threads|module|readline|repl)',
    '(?:node:)?(?:dns|http2|cluster|dgram|vm|v8|inspector)',
    'bun:sqlite',
    '@nestjs/(?:microservices|websockets|platform-express)(?:/.*)?',
    'class-(?:transformer|validator)(?:/.*)?',
    'graphql',
    'cheerio'
  ]
    .map((pattern) => `^${pattern}$`)
    .join('|')
);

const throwingModule = `const missing = (name) => new Proxy(function () {}, {
  get: (_target, key) => key === '__esModule' || key === 'then' ? undefined : missing(name + '.' + String(key)),
  apply: () => { throw new Error(name + ' is not available in a web worker'); },
  construct: () => { throw new Error(name + ' is not available in a web worker'); }
});
module.exports = missing(MODULE);`;

/** CommonJS, so a missing member links instead of failing the build's named-import check. */
function completedModule(name: string): string {
  const polyfill = unpolyfilled.has(name) ? '{}' : `require('node:${name}')`;

  return `module.exports = require(${JSON.stringify(runtime('polyfills.ts'))}).complete('${name}', ${polyfill});`;
}

/**
 * The worker entry: installs the browser globals with Bun's Node polyfills, then loads the
 * server. CommonJS keeps that order, which hoisted ES imports would not.
 */
const entry = `require(${JSON.stringify(runtime('globals.ts'))}).install({
  Buffer: require('node:buffer').Buffer,
  process: require('node:process')
});
require(${JSON.stringify(new URL('worker.ts', import.meta.url).pathname)});`;

type Resolution = { path: string; namespace?: string } | undefined;

/** The browser module for a Bun or Node built-in, or nothing for an ordinary package. */
function resolveRuntime(path: string, importer: string): Resolution {
  const name = path.replace(/^node:/, '');
  // The stand-ins themselves import the real polyfills they complete.
  const fromRuntime = importer.startsWith(runtime(''));

  if (unpolyfilled.has(name) || (polyfilled.test(path) && !fromRuntime))
    return { path: `${name}.completed`, namespace: 'polyfilled' };

  if (standIns[name] && !fromRuntime) return { path: standIns[name] };

  return unavailable.test(path) ? { path, namespace: 'unavailable' } : undefined;
}

/** The replacement for a first-party module the browser cannot run. */
function resolveSource(path: string, importer: string): Resolution {
  if (!path.startsWith('.') || !importer.startsWith(sources)) return undefined;

  const key = Bun.resolveSync(path, importer.slice(0, importer.lastIndexOf('/'))).slice(
    sources.length
  );

  return replaced[key] ? { path: key, namespace: 'replaced' } : undefined;
}

const browserRuntime: BunPlugin = {
  name: 'study-browser-runtime',
  setup(build) {
    const transpiler = new Bun.Transpiler({
      loader: 'ts',
      target: 'browser',
      // A string, because Bun's type for the object form omits the decorator options it reads.
      tsconfig: JSON.stringify({
        compilerOptions: { experimentalDecorators: true, emitDecoratorMetadata: true }
      })
    });

    build.onResolve({ filter: /^study-server-worker$/ }, ({ path }) => ({
      path,
      namespace: 'entry'
    }));
    build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
      // Bun's own polyfills, and the completed wrappers around them, import the originals.
      if (importer.endsWith('.completed') || importer.startsWith('/bun-vfs$$/')) return undefined;

      return resolveRuntime(path, importer) ?? resolveSource(path, importer);
    });
    build.onLoad({ filter: /.*/, namespace: 'entry' }, () => ({ contents: entry, loader: 'js' }));
    build.onLoad({ filter: /.*/, namespace: 'replaced' }, ({ path }) => ({
      contents: replaced[path] ?? '',
      loader: 'ts'
    }));
    build.onLoad({ filter: /.*/, namespace: 'polyfilled' }, ({ path }) => ({
      contents: completedModule(path.replace(/\.completed$/, '')),
      loader: 'js'
    }));
    build.onLoad({ filter: /.*/, namespace: 'unavailable' }, ({ path }) => ({
      contents: throwingModule.replace('MODULE', JSON.stringify(path)),
      loader: 'js'
    }));
    build.onLoad({ filter: /\/packages\/server\/(?:src|web)\/.*\.ts$/ }, async ({ path }) => ({
      contents: transpiler.transformSync(await Bun.file(path).text()),
      loader: 'js'
    }));
  }
};

/** Write `worker.js` and `sqlite3.wasm` into `outdir`, failing with Bun's build log. */
async function buildServerWorker(outdir: string): Promise<string> {
  const result = await Bun.build({
    entrypoints: ['study-server-worker'],
    outdir,
    naming: 'worker.js',
    target: 'browser',
    format: 'esm',
    minify: true,
    plugins: [browserRuntime],
    define: { 'process.env.NODE_ENV': '"production"' },
    throw: false
  });

  if (!result.success) throw new AggregateError(result.logs, 'Server worker build failed');

  await Bun.write(
    `${outdir}/sqlite3.wasm`,
    Bun.file(Bun.resolveSync('@sqlite.org/sqlite-wasm/sqlite3.wasm', import.meta.dir))
  );

  return `${outdir}/worker.js`;
}

const outdir = Bun.argv[2] ?? new URL('../../../target/web-worker', import.meta.url).pathname;

console.log(await buildServerWorker(outdir));
