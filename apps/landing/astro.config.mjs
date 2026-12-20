import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://nicksan222.github.io',
  base: '/study',
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'it'],
    routing: { prefixDefaultLocale: false }
  },
  // The logo masters, fonts and icons are the app's own files, outside this folder.
  vite: {
    resolve: {
      alias: {
        '#brand': Bun.fileURLToPath(new URL('../../packages/ui/assets', import.meta.url))
      }
    },
    server: { fs: { allow: ['../..'] } }
  }
});
