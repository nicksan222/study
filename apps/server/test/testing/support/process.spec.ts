import { expect, test } from 'vite-plus/test';

import { spawnScopedProcess, spawnTestProcessSync } from './process.ts';

test('disposing a scoped process stops and reaps a running command', async () => {
  const child = await (async () => {
    await using command = spawnScopedProcess(
      [process.execPath, '-e', "console.log('ready'); setInterval(() => {}, 1000)"],
      { stdout: 'pipe', stderr: 'pipe' }
    );
    const reader = command.stdout.getReader();

    try {
      expect(new TextDecoder().decode((await reader.read()).value)).toContain('ready');
      expect(command.exitCode).toBeNull();
    } finally {
      reader.releaseLock();
    }

    return command;
  })();

  await expect(child.exited).resolves.toEqual(expect.any(Number));
  expect(child.signalCode).toBe('SIGTERM');
});

test('synchronous commands preserve the exit status and output', () => {
  const result = spawnTestProcessSync([
    process.execPath,
    '-e',
    "console.log('observed'); process.exit(7)"
  ]);

  expect(result.exitCode).toBe(7);
  expect(result.stdout.toString()).toContain('observed');
});

test.each(['array', 'object'] as const)(
  'synchronous commands honor timeouts (%s options)',
  (form) => {
    const cmd = [
      process.execPath,
      '-e',
      "process.on('SIGTERM', () => {}); setTimeout(() => process.exit(0), 3000);"
    ];
    const result =
      form === 'array'
        ? spawnTestProcessSync(cmd, { timeout: 500 })
        : spawnTestProcessSync({ cmd, timeout: 500 });

    expect(result.signalCode).toBe('SIGKILL');
  }
);
