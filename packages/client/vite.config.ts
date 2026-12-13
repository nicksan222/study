import { studyRpcProxy } from '@study/tooling/development/rpc-proxy';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { defineConfig, normalizePath } from 'vite-plus';
import type { Plugin } from 'vite-plus';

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

// The server's configuration loads SharedArrayBuffer, which only a cross-origin isolated page has.
const isolated = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp'
};

/** Writes the server's Web Worker bundle into `outDir` with the server's `build:web`. */
async function buildWorkerBundle(outDir: string): Promise<void> {
  const build = Bun.spawn([process.execPath, 'run', 'build:web', outDir], {
    cwd: Bun.fileURLToPath(new URL('../server', import.meta.url)),
    stdout: 'ignore',
    stderr: 'pipe'
  });

  if ((await build.exited) !== 0) throw new Error(await new Response(build.stderr).text());
}

/**
 * `--mode worker` runs the server in a browser Web Worker: pages are cross-origin isolated and a
 * build writes the server's worker bundle beside the client.
 */
function serverWorker(): Plugin {
  let outDir: string | undefined;

  return {
    name: 'study-server-worker',
    config: (_config, { mode }) =>
      mode === 'worker' ? { server: { headers: isolated }, preview: { headers: isolated } } : {},
    configureServer(server) {
      if (server.config.mode === 'worker')
        throw new Error('Worker mode requires a build. Run the worker build and use Vite preview.');
    },
    configResolved(config) {
      if (config.mode === 'worker' && config.command === 'build')
        outDir = Bun.fileURLToPath(new URL(config.build.outDir, `file://${config.root}/`));
    },
    async closeBundle() {
      if (!outDir) return;

      await buildWorkerBundle(outDir);
    }
  };
}

export default defineConfig({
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
    serverWorker(),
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
  clearScreen: false,
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // Host edits on Docker bind mounts do not reliably emit filesystem events.
    watch: { usePolling: await Bun.file('/.dockerenv').exists(), interval: 300 },
    proxy: studyRpcProxy(process.env.STUDY_SERVER_URL ?? 'http://127.0.0.1:5201')
  },
  build: { outDir: 'dist', emptyOutDir: true },
  test: {
    server: {
      deps: {
        // Setup-owned providers and app-lifetime state keep one identity when subjects reset.
        external: [
          /\/packages\/ui\/src\//,
          /\/packages\/server\/src\/(?:api\/|.*\/(?:dto|entities)\/|.*\.(?:contract|shared)\.ts$)/,
          /\/packages\/client\/src\/(?:lib\/i18n|features\/assistant\/note|features\/note-workspace\/start-drafts\.queries)\.tsx?$/
        ]
      }
    },
    environment: 'jsdom',
    silent: 'passed-only',
    setupFiles: ['./src/test/setup.ts'],
    include: [
      'src/**/*.test.{ts,tsx}',
      '../ui/src/**/*.test.{ts,tsx}',
      '../localization/test/**/*.test.tsx'
    ],
    restoreMocks: true
  }
});
