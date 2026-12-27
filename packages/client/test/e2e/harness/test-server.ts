import { setEnvironment } from '@study/env';
import { buildTestServer } from '@study/server/testing/control';
import { temporaryDirectory } from '@study/server/testing/support';

/** Compiles the server every journey starts; workers inherit its path from this process. */
export default async function setup(): Promise<() => Promise<void>> {
  const directory = await temporaryDirectory({ executable: true, prefix: 'study-test-server-' });

  try {
    setEnvironment('STUDY_E2E_SERVER', await buildTestServer(directory.path));
  } catch (error) {
    await directory[Symbol.asyncDispose]();

    throw error;
  }

  return () => directory[Symbol.asyncDispose]();
}
