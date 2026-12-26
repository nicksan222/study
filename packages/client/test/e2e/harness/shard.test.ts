import { inheritedEnvironment } from '@study/env';
import { spawnScopedProcess } from '@study/server/testing/support';
import { test } from 'vite-plus/test';

import { temporaryArtifacts } from './temporary.ts';

test('interleaved shards deal long journeys first, then tests in turn, and keep ordered suites together', async ({
  expect,
  onTestFinished
}) => {
  const directory = await temporaryArtifacts({ onTestFinished });
  const config = `${directory}/playwright.config.ts`;
  const reporter = Bun.fileURLToPath(new URL('./shard.ts', import.meta.url));

  await Bun.write(
    config,
    `export default { testDir: ${JSON.stringify(directory)}, testMatch: '*.spec.ts', fullyParallel: true,
      reporter: [[${JSON.stringify(reporter)}], ['list']] };`
  );
  await Bun.write(
    `${directory}/a.spec.ts`,
    `import { test } from 'playwright/test';
    for (const title of ['slow 1', 'slow 2', 'slow 3', 'slow 4']) test(title, () => {});`
  );
  await Bun.write(
    `${directory}/b.spec.ts`,
    `import { test } from 'playwright/test';
    test.describe('ordered', () => {
      test.describe.configure({ mode: 'default' });
      test('ordered 1', () => {});
      test('ordered 2', () => {});
    });
    test('quick 1', () => {});
    test('long 1', { tag: '@long' }, () => {});
    test('long 2', { tag: '@long' }, () => {});
    test('long 3', { tag: '@long' }, () => {});`
  );

  async function shard(current: number) {
    await using child = spawnScopedProcess(
      ['bun', '--bun', 'playwright', 'test', '--config', config, '--list', `--shard=${current}/2`],
      {
        env: inheritedEnvironment({ PLAYWRIGHT_BROWSERS_PATH: `${directory}/no-browsers` }),
        stdout: 'pipe',
        stderr: 'pipe'
      }
    );
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ]);

    expect(code, stderr).toBe(0);

    return [...stdout.matchAll(/› (?:ordered › )?(\w+ \d)$/gm)].map((match) => match[1]);
  }

  // Playwright's own sharding would give the first shard slow 1 to 3.
  expect(await shard(1)).toEqual(['slow 2', 'slow 4', 'quick 1', 'long 1', 'long 3']);
  expect(await shard(2)).toEqual(['slow 1', 'slow 3', 'ordered 1', 'ordered 2', 'long 2']);
});
