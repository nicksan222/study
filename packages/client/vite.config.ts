import { mergeConfig } from 'vite-plus';

import { sharedClient } from './vite.app.ts';

export default mergeConfig(sharedClient, {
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
