import { serverWorker, signInCallbackPage, studyApp } from '@study/client/vite';
import { VitePWA } from 'vite-plugin-pwa';

import { sampleLibrary } from './sample-library.ts';
import { vercelInsights } from './vercel.ts';

// Vercel serves the app beside the website, at https://www.usestudy.app/app/.
export default studyApp(import.meta.url, {
  ...serverWorker(),
  base: '/app/',
  plugins: [
    vercelInsights(),
    sampleLibrary(),
    signInCallbackPage(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Study',
        short_name: 'Study',
        display: 'standalone',
        theme_color: '#1f1e1d',
        background_color: '#1f1e1d'
      },
      // Home-screen icons in the sizes each platform asks for, drawn from the logo.
      pwaAssets: { image: '../../packages/ui/assets/logo/study.svg', preset: 'minimal-2023' },
      workbox: {
        // Everything the app needs offline, the server's worker and SQLite included.
        globPatterns: ['**/*.{html,js,css,wasm,woff2,svg,png,ico}'],
        // The sign-in callback page is a file of its own, never the app's page.
        globIgnores: ['pdf-assets/**', 'auth/**'],
        navigateFallbackDenylist: [/\/auth\/callback\.html/],
        maximumFileSizeToCacheInBytes: 32 * 1024 * 1024,
        // PDF fonts and character maps are many and rarely needed: keep them once fetched.
        runtimeCaching: [
          { urlPattern: /\/pdf-assets\//, handler: 'CacheFirst', options: { cacheName: 'pdf' } }
        ]
      }
    })
  ]
});
