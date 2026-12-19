import { optionalEnvironment } from '@study/env';
import { testPolicy } from '@study/server/testing/support';
import { defineConfig } from 'playwright/test';

const port = 4174;

// The journeys in packages/client drive a separate server process. Here the server runs in the page's own worker.
export default defineConfig({
  testDir: './test',
  testMatch: /\.test\.ts$/,
  forbidOnly: true,
  fullyParallel: true,
  workers: testPolicy.workers.local,
  timeout: testPolicy.tests.browser,
  expect: { timeout: testPolicy.asyncTimeout },
  outputDir: './test-results/playwright',
  preserveOutput: optionalEnvironment('E2E_REVIEW') ? 'always' : 'failures-only',
  reporter: [['list'], ['html', { outputFolder: './test-results/report', open: 'never' }]],
  webServer: {
    command: `bun --bun vp preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false
  },
  use: {
    baseURL: `http://localhost:${port}`,
    browserName: 'chromium',
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    launchOptions: { args: ['--disable-lcd-text'] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  }
});
