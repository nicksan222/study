import { optionalEnvironment } from '@study/env';
import { testPolicy } from '@study/server/testing/support';
import { defineConfig } from 'playwright/test';

import { appUnderTest } from './test/e2e/harness/app.ts';
import { launchOptions } from './test/e2e/harness/launch.ts';
import { workflowSelection } from './test/e2e/harness/preflight.ts';

export default defineConfig({
  testDir: './test/e2e',
  testMatch: [/\/e2e\/[^/]+\.test\.ts$/, /\.browser\.test\.ts$/],
  globalSetup: [
    './test/e2e/harness/environment.ts',
    './test/e2e/harness/preflight.ts',
    './test/e2e/harness/test-server.ts'
  ],
  forbidOnly: true,
  updateSnapshots: 'none',
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
  fullyParallel: true,
  workers: testPolicy.workers.local,
  timeout: testPolicy.tests.browser,
  expect: { timeout: testPolicy.asyncTimeout },
  grep: await workflowSelection(import.meta.filename, optionalEnvironment('E2E_UPDATE')),
  outputDir: `${appUnderTest}/test-results/playwright`,
  preserveOutput: optionalEnvironment('E2E_REVIEW') ? 'always' : 'failures-only',
  reporter: [
    ['list'],
    ['./test/e2e/harness/shard.ts'],
    ['json', { outputFile: `${appUnderTest}/test-results/timings/report.json` }],
    ['html', { outputFolder: `${appUnderTest}/test-results/report`, open: 'never' }]
  ],
  use: {
    browserName: 'chromium',
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'dark',
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    launchOptions,
    trace: optionalEnvironment('E2E_REVIEW') ? 'on' : 'retain-on-failure',
    screenshot: 'only-on-failure'
  }
});
