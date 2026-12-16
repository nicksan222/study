import { optionalEnvironment } from '@study/env';
import { testPolicy } from '@study/server/testing/support';
import { defineConfig } from 'vite-plus';

/** Native dictation exercises each registered model using explicitly prepared local assets. */
export default defineConfig({
  root: Bun.fileURLToPath(new URL('../../../', import.meta.url)),
  oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
  test: {
    name: 'voice-native',
    setupFiles: ['packages/server/test/testing/reflect.ts'],
    reporters: optionalEnvironment('CI')
      ? ['verbose', ['junit', { outputFile: 'tooling/test-results/vitest/voice.xml' }]]
      : ['verbose'],
    include: ['tooling/testing/voice/native.integration.ts'],
    pool: 'forks',
    maxWorkers: 1,
    testTimeout: testPolicy.tests.integration
  }
});
