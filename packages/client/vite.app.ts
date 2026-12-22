/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Builds a Study app: the shared client wired to the backend its app declares.       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Owns the client's plugins, assets and dev server.                                      │
 * │ - Resolves `study:backend` to the app's `backend.ts` and builds into the app's `dist`.   │
 * │ - Bundles the server for an app that runs it in a Web Worker.                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { optionalEnvironment } from '@study/env';
import { studyRpcProxy } from '@study/tooling/development/rpc-proxy';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineEnv } from 'unenv';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { defineConfig, mergeConfig, normalizePath } from 'vite-plus';
import type { UserConfig } from 'vite-plus';

export { signInCallbackPage } from './sign-in-page.ts';

/** A path inside the client package. */
const here = (path: string) => Bun.fileURLToPath(new URL(path, import.meta.url));

/** A file shipped by `pkg`, for Vite to copy or alias. */
function packaged(pkg: string, entry: string): string {
  const manifest = Bun.pathToFileURL(Bun.resolveSync(`${pkg}/package.json`, import.meta.dir));

  return normalizePath(Bun.fileURLToPath(new URL(entry, manifest)));
}

const pdfAssets = ['cmaps', 'iccs', 'standard_fonts', 'wasm'].map((folder) => ({
  src: packaged('pdfjs-dist', folder),
  dest: `pdf-assets/${folder}`,
  rename: { stripBase: true } as const
}));

// Host edits on Docker bind mounts do not reliably emit filesystem events.
const insideDocker = await Bun.file('/.dockerenv').exists();

/** The shared client wherever it is built or tested. */
export const sharedClient = defineConfig({
  root: here('.'),
  publicDir: here('../ui/assets/logo'),
  // The shared client also runs in system webviews that can lag modern browsers.
  resolve: {
    alias: [{ find: /^pdfjs-dist$/, replacement: packaged('pdfjs-dist', 'legacy/build/pdf.mjs') }]
  },
  plugins: [
    tanstackRouter({
      target: 'react',
      quoteStyle: 'single',
      routesDirectory: here('src/routes'),
      generatedRouteTree: here('src/routeTree.gen.ts'),
      autoCodeSplitting: true
    }),
    react(),
    tailwindcss(),
    viteStaticCopy({
      targets: [
        ...pdfAssets,
        { src: packaged('pdfjs-dist', 'LICENSE'), dest: 'pdf-assets', rename: { stripBase: true } },
        {
          src: packaged('react-pdf', 'LICENSE'),
          dest: 'pdf-assets',
          rename: { stripBase: true, name: 'LICENSE_REACT_PDF' }
        }
      ]
    })
  ],
  clearScreen: false
});

/**
 * The Study app whose `vite.config.ts` lives at `configUrl`: the shared client, talking to the
 * backend that the app's `backend.ts` exports, built into the app's `dist`. The app's own
 * `options` merge last. Its dev and preview servers forward RPC to `STUDY_SERVER_URL`, read on
 * each call because `bun dev` and the journeys set it to the server they start.
 */
export function studyApp(configUrl: string, options: UserConfig = {}): UserConfig {
  const app = (path: string) => Bun.fileURLToPath(new URL(path, configUrl));
  const proxy = studyRpcProxy(optionalEnvironment('STUDY_SERVER_URL') ?? 'http://127.0.0.1:5201');

  const preset = mergeConfig(sharedClient, {
    resolve: { alias: [{ find: 'study:backend', replacement: app('backend.ts') }] },
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      watch: { usePolling: insideDocker, interval: 300 },
      proxy
    },
    preview: { host: '0.0.0.0', proxy },
    build: { outDir: app('dist'), emptyOutDir: true }
  });

  return mergeConfig(preset, options);
}

/**
 * Options for an app whose `backend.ts` runs the server in a Web Worker. The worker is built
 * from the server's sources, which use Nest's decorators. Nest and the packages around it
 * import Node's built-in modules and globals, which `unenv` provides in a browser.
 */
export function serverWorker(): UserConfig {
  const { env } = defineEnv({ nodeCompat: true, resolve: true });

  return {
    resolve: { alias: env.alias },
    oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
    worker: {
      format: 'es',
      rolldownOptions: {
        transform: { inject: env.inject as Record<string, string | [string, string]> }
      }
    }
  };
}
