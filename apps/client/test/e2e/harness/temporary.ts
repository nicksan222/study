import { temporaryDirectory } from '@study/server/testing/support';
import type { TestContext } from 'vite-plus/test';

/** Harness contract fixtures remain temporary even when they deliberately fail cleanup. */
export async function temporaryArtifacts({
  onTestFinished
}: Pick<TestContext, 'onTestFinished'>): Promise<string> {
  const directory = await temporaryDirectory({
    directory: Bun.fileURLToPath(new URL('../../../../../target/test-fixtures', import.meta.url)),
    prefix: 'e2e-'
  });

  onTestFinished(() => directory[Symbol.asyncDispose]());

  return directory.path;
}
