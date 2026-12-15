import { testPolicy } from '@study/server/testing/support';
import { defineConfig } from 'playwright/test';

import { launchOptions } from './test/e2e/harness/launch.ts';
import { workflowSelection } from './test/e2e/harness/preflight.ts';

// One suite, run by each app against its own build: `bun run --cwd apps/<app> e2e`.
const app = (process.env.STUDY_E2E_APP ??= process.cwd());

if (!(await Bun.file(`${app}/backend.ts`).exists()))
  throw new Error(`Run journeys from an app, such as apps/desktop, not ${app}`);

export default defineConfig({
  testDir: './test/e2e',
  testMatch: [/\/e2e\/[^/]+\.test\.ts$/, /\.browser\.test\.ts$/],
  globalSetup: ['./test/e2e/harness/environment.ts', './test/e2e/harness/preflight.ts'],
  forbidOnly: true,
  updateSnapshots: 'none',
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
  fullyParallel: true,
  workers: testPolicy.workers.local,
  timeout: testPolicy.tests.browser,
  expect: { timeout: testPolicy.asyncTimeout },
  grep: await workflowSelection(import.meta.filename, process.env.E2E_UPDATE),
  outputDir: `${app}/test-results/playwright`,
  preserveOutput: process.env.E2E_REVIEW ? 'always' : 'failures-only',
  reporter: [['list'], ['html', { outputFolder: `${app}/test-results/report`, open: 'never' }]],
  use: {
    browserName: 'chromium',
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'dark',
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    launchOptions,
    trace: process.env.E2E_REVIEW ? 'on' : 'retain-on-failure',
    screenshot: 'only-on-failure'
  }
});
