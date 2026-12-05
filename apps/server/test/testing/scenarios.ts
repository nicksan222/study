import { test as base } from 'vite-plus/test';

import { createTestApp } from './create-test-app.ts';
import type { TestApp, TestAppOptions } from './create-test-app.ts';

export interface ScenarioFixtures {
  /** Options for this test's application; override with `test.scoped({ appOptions })`. */
  readonly appOptions: TestAppOptions;
  /** The full application over a fresh database, closed when the test ends. */
  readonly app: TestApp;
}

/** `test` with a running application per test. */
export const test = base.extend<ScenarioFixtures>({
  appOptions: [{}, { injected: false }],
  app: async ({ appOptions }, use) => {
    const app = await createTestApp(appOptions);

    try {
      await use(app);
    } finally {
      await app.close();
    }
  }
});
