import { optionalEnvironment } from '@study/env';
import { defineConfig } from 'vite-plus';

import { testPolicy } from './packages/server/test/testing/support/config.ts';
import { fmt } from './tooling/oxc-config/fmt.ts';
import { lint } from './tooling/oxc-config/lint.ts';

export default defineConfig({
  root: Bun.fileURLToPath(new URL('.', import.meta.url)),
  fmt,
  lint,
  test: {
    reporters: optionalEnvironment('CI')
      ? ['verbose', ['junit', { outputFile: `${process.cwd()}/test-results/vitest/junit.xml` }]]
      : ['verbose'],
    maxWorkers: testPolicy.workers[optionalEnvironment('CI') ? 'ci' : 'local'],
    silent: 'passed-only',
    projects: [
      'packages/client',
      {
        oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
        test: {
          name: 'server',
          setupFiles: ['packages/server/test/testing/reflect.ts'],
          environment: 'node',
          globals: true,
          include: [
            'packages/server/src/**/*.spec.ts',
            'packages/server/test/app.spec.ts',
            'packages/server/test/testing/support/*.spec.ts'
          ],
          exclude: ['**/*.remote.spec.ts'],
          pool: 'forks',
          testTimeout: testPolicy.tests.server,
          hookTimeout: testPolicy.hookTimeout
        }
      },
      {
        // Opt-in: needs a Turso account. Only `bun run remote:e2e` and its CI lane select it.
        oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
        test: {
          name: 'remote',
          setupFiles: ['packages/server/test/testing/reflect.ts'],
          environment: 'node',
          include: ['packages/server/src/**/*.remote.spec.ts'],
          provide: { tursoPlatformToken: optionalEnvironment('TURSO_PLATFORM_TOKEN') ?? '' },
          pool: 'forks',
          testTimeout: testPolicy.tests.integration,
          hookTimeout: testPolicy.hookTimeout
        }
      },
      {
        test: {
          name: 'localization',
          environment: 'node',
          include: ['packages/localization/test/**/*.test.ts'],
          testTimeout: testPolicy.tests.unit
        }
      },
      {
        oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
        test: {
          name: 'client-api',
          setupFiles: [
            'packages/client/src/test/setup.ts',
            'packages/server/test/testing/reflect.ts'
          ],
          environment: './packages/server/test/testing/dom-environment.ts',
          include: ['packages/client/src/lib/api/**/*.spec.{ts,tsx}'],
          sequence: { groupOrder: 1 },
          pool: 'forks',
          testTimeout: testPolicy.tests.server,
          hookTimeout: testPolicy.hookTimeout
        }
      },
      {
        test: {
          name: 'env',
          environment: 'node',
          include: ['packages/env/src/**/*.spec.ts'],
          testTimeout: testPolicy.tests.unit
        }
      },
      {
        test: {
          name: 'theme',
          environment: 'node',
          include: ['packages/theme/src/**/*.spec.ts'],
          testTimeout: testPolicy.tests.unit
        }
      },
      {
        test: {
          name: 'database',
          setupFiles: ['packages/server/test/testing/reflect.ts'],
          environment: 'node',
          include: ['packages/server/test/database/**/*.test.ts'],
          pool: 'forks',
          testTimeout: testPolicy.tests.server,
          hookTimeout: testPolicy.hookTimeout
        }
      },
      {
        oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
        test: {
          name: 'tooling',
          setupFiles: ['packages/server/test/testing/reflect.ts'],
          exclude: [
            '**/*.browser.test.ts',
            '**/test-results/**',
            'tooling/testing/integrations/providers/**'
          ],
          environment: 'node',
          include: [
            'tooling/**/*.test.ts',
            'apps/web/*.spec.ts',
            'packages/client/test/e2e/harness/**/*.test.ts',
            'apps/desktop/src-tauri/tests/**/*.test.mjs'
          ],
          pool: 'forks',
          testTimeout: testPolicy.tests.unit
        }
      }
    ]
  }
});
