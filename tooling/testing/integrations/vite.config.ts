/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Configures native discovery and reporting for provider integration tests.          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Discovers ordinary provider tests and writes their native JUnit report.                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ This configuration runs once inside the disposable provider test environment.            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { optionalEnvironment } from '@study/env';
import { testPolicy } from '@study/server/testing/support';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  root: Bun.fileURLToPath(new URL('../../../', import.meta.url)),
  oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
  test: {
    name: 'integrations',
    setupFiles: ['packages/server/test/testing/reflect.ts'],
    reporters: [
      'verbose',
      ['junit', { outputFile: 'tooling/test-results/vitest/integrations.xml' }]
    ],
    include: ['tooling/testing/integrations/providers/**/*.integration.test.ts'],
    pool: 'forks',
    maxWorkers: testPolicy.workers[optionalEnvironment('CI') ? 'ci' : 'local'],
    testTimeout: testPolicy.tests.integration,
    hookTimeout: testPolicy.hookTimeout
  }
});
