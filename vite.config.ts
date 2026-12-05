import { defineConfig } from 'vite-plus';

import { testPolicy } from './apps/server/test/testing/support/config.ts';
import { fmt } from './tooling/oxc-config/fmt.ts';
import { lint } from './tooling/oxc-config/lint.ts';

export default defineConfig({
  root: Bun.fileURLToPath(new URL('.', import.meta.url)),
  fmt,
  lint,
  test: {
    reporters: process.env.CI
      ? ['verbose', ['junit', { outputFile: `${process.cwd()}/test-results/vitest/junit.xml` }]]
      : ['verbose'],
    maxWorkers: testPolicy.workers[process.env.CI ? 'ci' : 'local'],
    silent: 'passed-only',
    projects: [
      'apps/client',
      {
        oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
        test: {
          name: 'server',
          setupFiles: ['apps/server/test/testing/reflect.ts'],
          environment: 'node',
          globals: true,
          include: [
            'apps/server/src/**/*.spec.ts',
            'apps/server/test/app.spec.ts',
            'apps/server/test/testing/support/*.spec.ts'
          ],
          pool: 'forks',
          testTimeout: testPolicy.tests.server,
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
          setupFiles: ['apps/client/src/test/setup.ts', 'apps/server/test/testing/reflect.ts'],
          environment: './apps/server/test/testing/dom-environment.ts',
          include: ['apps/client/src/lib/api/**/*.spec.{ts,tsx}'],
          sequence: { groupOrder: 1 },
          pool: 'forks',
          testTimeout: testPolicy.tests.server,
          hookTimeout: testPolicy.hookTimeout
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
          setupFiles: ['apps/server/test/testing/reflect.ts'],
          environment: 'node',
          include: ['apps/server/test/database/**/*.test.ts'],
          pool: 'forks',
          testTimeout: testPolicy.tests.server,
          hookTimeout: testPolicy.hookTimeout
        }
      },
      {
        oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
        test: {
          name: 'tooling',
          setupFiles: ['apps/server/test/testing/reflect.ts'],
          exclude: [
            '**/*.browser.test.ts',
            '**/test-results/**',
            'tooling/testing/integrations/providers/**'
          ],
          environment: 'node',
          include: [
            'tooling/**/*.test.ts',
            'apps/client/test/e2e/harness/**/*.test.ts',
            'apps/desktop/src-tauri/tests/**/*.test.mjs'
          ],
          pool: 'forks',
          testTimeout: testPolicy.tests.unit
        }
      }
    ]
  }
});
