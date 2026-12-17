/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Configures the opt-in suite that runs against real hosted services.                │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Discovers remote tests and writes their native JUnit report.                           │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Only `bun run remote:e2e` and its CI lane run it; each test removes what it creates.     │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { testPolicy } from '@study/server/testing/support';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  root: Bun.fileURLToPath(new URL('../../../', import.meta.url)),
  oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
  test: {
    name: 'remote',
    setupFiles: ['packages/server/test/testing/reflect.ts'],
    reporters: ['verbose', ['junit', { outputFile: 'tooling/test-results/vitest/remote.xml' }]],
    include: ['tooling/testing/remote/**/*.remote.test.ts'],
    pool: 'forks',
    hookTimeout: testPolicy.hookTimeout
  }
});
