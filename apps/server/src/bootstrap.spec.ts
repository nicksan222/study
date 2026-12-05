import { spawnScopedProcess } from '@study/testing/process';
import { expect, test } from 'vite-plus/test';

test('runs shutdown when the parent closes its pipes before readiness', async () => {
  await using child = spawnScopedProcess(
    [
      process.execPath,
      '-e',
      `import { announceServer } from './src/bootstrap.ts';
       await new Promise((resolve) => process.stdin.once('data', resolve));
       announceServer({ url: 'http://127.0.0.1:1234' }, async () => {
         process.stderr.write('closed');
       });`
    ],
    {
      cwd: Bun.fileURLToPath(new URL('../', import.meta.url)),
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe'
    }
  );

  await child.stdout.cancel();
  child.stdin.write('announce');
  await child.stdin.end();

  expect(await child.exited).toBe(0);
  expect(await new Response(child.stderr).text()).toBe('closed');
});
