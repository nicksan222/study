/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Builds a Study app: the shared client wired to the backend its app declares.       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Owns the client's plugins, assets and dev server.                                      │
 * │ - Resolves `study:backend` to the app's `backend.ts` and builds into the app's `dist`.   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { studyRpcProxy } from '@study/tooling/development/rpc-proxy';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { defineConfig, mergeConfig, normalizePath } from 'vite-plus';
import type { UserConfig } from 'vite-plus';

const pdfPackage = Bun.pathToFileURL(Bun.resolveSync('pdfjs-dist/package.json', import.meta.dir));

const reactPdfPackage = Bun.pathToFileURL(
  Bun.resolveSync('react-pdf/package.json', import.meta.dir)
);

const pdfAsset = (entry: string) => normalizePath(Bun.fileURLToPath(new URL(entry, pdfPackage)));

const pdfAssets = ['cmaps', 'iccs', 'standard_fonts', 'wasm'].map((folder) => ({
  src: pdfAsset(folder),
  dest: `pdf-assets/${folder}`,
  rename: { stripBase: true } as const
}));

// Host edits on Docker bind mounts do not reliably emit filesystem events.
const insideDocker = await Bun.file('/.dockerenv').exists();

/** The shared client wherever it is built or tested. */
export const client = defineConfig({
  root: Bun.fileURLToPath(new URL('.', import.meta.url)),
  publicDir: Bun.fileURLToPath(new URL('../ui/assets/logo', import.meta.url)),
  // The shared client also runs in system webviews that can lag modern browsers.
  resolve: {
    alias: [{ find: /^pdfjs-dist$/, replacement: pdfAsset('legacy/build/pdf.mjs') }]
  },
  plugins: [
    tanstackRouter({
      target: 'react',
      quoteStyle: 'single',
      routesDirectory: Bun.fileURLToPath(new URL('./src/routes', import.meta.url)),
      generatedRouteTree: Bun.fileURLToPath(new URL('./src/routeTree.gen.ts', import.meta.url)),
      autoCodeSplitting: true
    }),
    react(),
    tailwindcss(),
    viteStaticCopy({
      targets: [
        ...pdfAssets,
        { src: pdfAsset('LICENSE'), dest: 'pdf-assets', rename: { stripBase: true } },
        {
          src: normalizePath(Bun.fileURLToPath(new URL('LICENSE', reactPdfPackage))),
          dest: 'pdf-assets',
          rename: { stripBase: true, name: 'LICENSE_REACT_PDF' }
        }
      ]
    })
  ],
  clearScreen: false
});

/**
 * The Study app whose `vite.config.ts` lives at `config`: the shared client, talking to the
 * backend that the app's `backend.ts` exports, built into the app's `dist`. The app's own
 * `options` merge last. Its dev and preview servers forward RPC to `STUDY_SERVER_URL`.
 */
export function studyApp(config: string, options: UserConfig = {}): UserConfig {
  const app = (path: string) => Bun.fileURLToPath(new URL(path, config));
  const proxy = studyRpcProxy(process.env.STUDY_SERVER_URL ?? 'http://127.0.0.1:5201');

  const preset = mergeConfig(client, {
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
