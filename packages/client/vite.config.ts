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

// The dark theme's `--background`, which is also the logo's ink.
const shellColor = '#1f1e1d';

const appIcon = (file: string) =>
  Bun.file(
    Bun.fileURLToPath(new URL(`../../apps/desktop/src-tauri/icons/${file}`, import.meta.url))
  );

const icons = [
  { src: 'icons/study-256.png', sizes: '256x256', file: appIcon('128x128@2x.png') },
  { src: 'icons/study-512.png', sizes: '512x512', file: appIcon('icon.png') }
];

const manifest = {
  name: 'Study',
  short_name: 'Study',
  id: './',
  start_url: './',
  scope: './',
  display: 'standalone',
  theme_color: shellColor,
  background_color: shellColor,
  icons: icons.map(({ src, sizes }) => ({ src, sizes, type: 'image/png' }))
};

/** Writes `sw.js`, which precaches every other file the build wrote into `outDir`. */
async function buildServiceWorker(outDir: string): Promise<void> {
  const files = (await Array.fromAsync(new Bun.Glob('**').scan(outDir))).sort();
  const digest = new Bun.CryptoHasher('sha256');

  for (const file of files) digest.update(file).update(await Bun.file(`${outDir}/${file}`).bytes());

  const shell = {
    version: digest.digest('hex').slice(0, 16),
    // The scope URL serves the page itself.
    files: files.map((file) => (file === 'index.html' ? './' : file))
  };
  const result = await Bun.build({
    entrypoints: [Bun.fileURLToPath(new URL('./src/service-worker.ts', import.meta.url))],
    outdir: outDir,
    naming: 'sw.js',
    target: 'browser',
    minify: true,
    define: { STUDY_SHELL: JSON.stringify(shell) },
    throw: false
  });

  if (!result.success) throw new AggregateError(result.logs, 'Service worker build failed');
}

/**
 * KaTeX's `@font-face` rules list woff2 before woff and ttf fallbacks. Every browser and webview
 * Study runs in supports woff2 and loads only the first format it supports, so the build drops
 * the fallbacks instead of emitting, and precaching, files no page requests.
 */
function katexWoff2Only(): Plugin {
  return {
    name: 'study-katex-woff2-only',
    // Before Vite's CSS plugin, which emits every file a stylesheet names.
    enforce: 'pre',
    transform: (code, id) =>
      id.endsWith('/katex/dist/katex.min.css')
        ? code.replaceAll(/,url\([^)]+\) format\("(?:woff|truetype)"\)/g, '')
        : undefined
  };
}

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
 * build writes the server's worker bundle beside the client, with a web app manifest and a
 * service worker that keeps the build available offline. The dev server builds the worker bundle
 * once when it starts and serves it from memory, without a manifest or service worker, so server
 * source changes need a restart.
 */
function serverWorker(): Plugin {
  let outDir: string | undefined;
  let base = '/';

  return {
    name: 'study-server-worker',
    config: (_config, { mode }) =>
      mode === 'worker' ? { server: { headers: isolated }, preview: { headers: isolated } } : {},
    configResolved(config) {
      base = config.base;

      if (config.mode === 'worker' && config.command === 'build')
        outDir = Bun.fileURLToPath(new URL(config.build.outDir, `file://${config.root}/`));
    },
    transformIndexHtml: () =>
      outDir
        ? [
            { tag: 'link', attrs: { rel: 'manifest', href: `${base}manifest.webmanifest` } },
            { tag: 'meta', attrs: { name: 'theme-color', content: shellColor } }
          ]
        : [],
    async generateBundle() {
      if (!outDir) return;

      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify(manifest)
      });

      for (const { src, file } of icons)
        this.emitFile({ type: 'asset', fileName: src, source: await file.bytes() });
    },
    async configureServer(server) {
      if (server.config.mode !== 'worker') return;

      const files = new Map<string, { type: string; bytes: Uint8Array }>();
      const directory = `${server.config.cacheDir}/server-worker-${crypto.randomUUID()}`;

      try {
        await buildWorkerBundle(directory);

        for await (const name of new Bun.Glob('*').scan(directory)) {
          const file = Bun.file(`${directory}/${name}`);

          files.set(name, { type: file.type, bytes: await file.bytes() });
        }
      } finally {
        await Bun.$`rm -rf ${directory}`.quiet();
      }

      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname;
        const file = path.startsWith(base) ? files.get(path.slice(base.length)) : undefined;

        if (!file) return next();

        response.writeHead(200, { ...isolated, 'content-type': file.type });
        response.end(file.bytes);
      });
    },
    async closeBundle() {
      if (!outDir) return;

      await buildWorkerBundle(outDir);
      await buildServiceWorker(outDir);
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
    katexWoff2Only(),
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
