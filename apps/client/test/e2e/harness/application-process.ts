import { createStudyClient } from '@study/contracts';
import { createControlClient, launchedSchema, launcher } from '@study/server/testing/control';
import type { LaunchOptions } from '@study/server/testing/control';
import { testPolicy } from '@study/testing';
import { spawnScopedProcess } from '@study/testing/process';
import { createTestResources } from '@study/testing/resources';

async function startupLine(stdout: ReadableStream<Uint8Array>) {
  const reader = stdout.getReader();
  const decoder = new TextDecoder();
  let output = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) throw new Error(`Study subprocess exited before announcing its ports: ${output}`);

      output += decoder.decode(value, { stream: true });
      const end = output.indexOf('\n');

      if (end >= 0) return launchedSchema.parse(JSON.parse(output.slice(0, end)));
    }
  } finally {
    reader.releaseLock();
  }
}

/** Starts one real application and leaves its loopback control surface in the test process. */
export async function launchApplication(options: LaunchOptions) {
  await using resources = createTestResources();
  const child = spawnScopedProcess([process.execPath, launcher.entry, JSON.stringify(options)], {
    cwd: launcher.cwd,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit'
  });

  resources.defer(() => child[Symbol.asyncDispose]());

  const deadline = Promise.withResolvers<never>();
  const timer = setTimeout(
    () => deadline.reject(new Error('Study subprocess did not announce its ports')),
    testPolicy.processStartupTimeout
  );
  const launched = await Promise.race([startupLine(child.stdout), deadline.promise]).finally(() =>
    clearTimeout(timer)
  );
  const owner = resources.move();

  return {
    url: launched.url,
    client: createStudyClient({ url: launched.url }),
    control: createControlClient(launched.control),
    close: owner.close
  };
}
